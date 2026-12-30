import AsyncStorage from '@react-native-async-storage/async-storage';
import axios, { type AxiosError, type AxiosRequestConfig } from 'axios';

import { RejectEnum, ResultEnum } from '@/api/enum';
import { ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY } from '@/lib/constants';
import { LocalUser } from '@/lib/user';
import { type RejectError } from '@/types/reject-error';
import { isApiData, isHeaders, isNativeLoginError } from '@/types/type-guards';
import { Platform } from 'react-native';
import DeviceInfo from 'react-native-device-info';

const baseURL = 'https://fzuhelper.west2.online/';

const commonHeaders = {
  // 禁用本地缓存
  'Cache-Control': 'no-cache, no-store, must-revalidate',
  Pragma: 'no-cache',
  Expires: '0',
  // 私有接口请求头
  'X-App-Version': DeviceInfo.getBuildNumber(),
  'X-App-Platform': Platform.OS,
};

const request = axios.create({ baseURL, timeout: 5000, headers: commonHeaders });

type RetryableRequestConfig = AxiosRequestConfig & { _authRetried?: boolean };

// 登录接口本身需要携带新教务凭据，不等待重登任务且鉴权失败直接报错
const ACCESS_TOKEN_URL = '/api/v1/login/access-token';
// 不等待自动刷新/重登任务的接口，防止死锁或阻塞开屏请求
const AUTH_WAIT_SKIP_URLS = [
  ACCESS_TOKEN_URL,
  '/api/v1/launch-screen/screen',
  '/api/v1/launch-screen/image/point-time',
];

// 单飞的 AccessToken 刷新任务；教务重登的单飞锁由 LocalUser.login() 统一提供
let refreshTokenTask: Promise<void> | null = null;

const refreshToken = async (headers: unknown) => {
  if (!isHeaders(headers)) return;
  if (headers['access-token']) {
    await AsyncStorage.setItem(ACCESS_TOKEN_KEY, headers['access-token']);
  }
  if (headers['refresh-token']) {
    await AsyncStorage.setItem(REFRESH_TOKEN_KEY, headers['refresh-token']);
  }
};

// 用于提供类型检查，本文件中所有的 throw 和 Promise.reject 都应该使用这个保证类型安全
function rejectWith(obj: RejectError) {
  return Promise.reject(obj);
}

// 对于失败的样例，我们会返回一个 Promise.reject，但并不会直接回到页面逻辑，会在 hooks/useSafeResponseSolve.ts 中进一步处理
request.interceptors.response.use(
  async response => {
    const data: unknown = response.data;
    const config = response.config as RetryableRequestConfig;

    // 不要删除，便于调试使用
    // console.log('url:', config.url, 'method:', config.method, 'status:', response.status);
    // console.log('data:', data);

    if (isApiData(data)) {
      // 鉴权出现问题
      if (data.code === ResultEnum.AuthInvalidCode) {
        return rejectWith({ type: RejectEnum.AuthFailed });
      }

      if (
        config.url === ACCESS_TOKEN_URL &&
        (data.code === ResultEnum.BizJwchCookieExceptionCode || data.code === ResultEnum.AuthAccessExpiredCode)
      ) {
        return rejectWith({ type: RejectEnum.NativeLoginFailed, data: '登录验证失败' });
      }

      // accessToken 过期
      if (data.code === ResultEnum.AuthAccessExpiredCode) {
        if (config._authRetried) {
          return rejectWith({ type: RejectEnum.AuthFailed });
        }
        console.log('触发服务端 AccessToken 过期代码，执行自动刷新');
        const isInitiator = !refreshTokenTask;
        if (!refreshTokenTask) {
          const task = (async () => {
            const res = await axios.get('/api/v1/login/refresh-token', {
              baseURL,
              timeout: 5000,
              headers: {
                Authorization: await AsyncStorage.getItem(REFRESH_TOKEN_KEY),
                ...commonHeaders,
              },
            });
            if (res.data.code !== ResultEnum.SuccessCode) {
              // 这里颗粒度粗一点，直接表示鉴权失败，统一返回 Login 页
              throw new Error(JSON.stringify(res.data));
            }
            await refreshToken(res.headers);
          })().finally(() => {
            if (refreshTokenTask === task) refreshTokenTask = null;
          });
          refreshTokenTask = task;
        }
        try {
          await refreshTokenTask;
          config._authRetried = true;
          return request(config);
        } catch (error: unknown) {
          console.log('refresh token error:', error); // 此处可以控制台打印一下问题
          if (!isInitiator) {
            return Promise.reject(new axios.CanceledError('刷新令牌未完成'));
          }
          return rejectWith({ type: RejectEnum.AuthFailed });
        }
      }
      // 处理 jwch cookie异常
      if (data.code === ResultEnum.BizJwchCookieExceptionCode) {
        if (config._authRetried) {
          return rejectWith({ type: RejectEnum.ReLoginFailed, data: '教务凭据刷新后仍无效' });
        }
        console.log('触发教务系统 Cookie 过期，执行自动重登');
        // 复用 LocalUser.login() 的单飞锁，避免与外部重登并发冲突
        const isInitiator = !LocalUser.pendingLogin;
        try {
          await LocalUser.login();
          config._authRetried = true;
          if (config.headers) {
            delete config.headers.Id;
            delete config.headers.Cookies;
          }
          return request(config);
        } catch (error: unknown) {
          console.log('relogin error:', error); // 此处可以控制台打印一下问题
          if (!isInitiator) {
            return Promise.reject(new axios.CanceledError('登录未完成'));
          }
          if (isNativeLoginError(error)) {
            return rejectWith({ type: RejectEnum.ReLoginFailed, data: error.data });
          } else {
            return rejectWith({ type: RejectEnum.ReLoginFailed, data: '未知错误' });
          }
        }
      }
      // 处理 jwch 未进行评测
      if (data.code === ResultEnum.BizJwchEvaluationNotFoundCode) {
        return rejectWith({
          type: RejectEnum.EvaluationNotFound,
          data: data.message,
        });
      }

      // 其他错误
      if (data.code !== ResultEnum.SuccessCode) {
        // 业务错误
        return rejectWith({
          type: RejectEnum.BizFailed,
          data: response.data,
        });
      }
    }

    // 更新 AccessToken 和 refreshToken
    await refreshToken(response.headers);
    return response;
  },
  (error: AxiosError<any, any>) => {
    if (axios.isCancel(error)) return Promise.reject(error);
    // 请求超时
    if (error.message.indexOf('timeout') !== -1) {
      return rejectWith({ type: RejectEnum.Timeout });
    }
    // 网络故障
    if (error.message.indexOf('Network Error') !== -1) {
      return rejectWith({ type: RejectEnum.NetworkError });
    }

    return rejectWith({ type: RejectEnum.InternalFailed, data: error });
  },
);

request.interceptors.request.use(async config => {
  // 等待正在进行的 token 刷新或教务静默重登完成；跳过白名单接口避免死锁或阻塞开屏请求。
  const pendingAuthTask = AUTH_WAIT_SKIP_URLS.includes(config.url ?? '')
    ? null
    : (refreshTokenTask ?? LocalUser.pendingLogin);
  if (pendingAuthTask) {
    try {
      await pendingAuthTask;
    } catch {
      throw new axios.CanceledError('登录未完成');
    }
  }
  // 用于 api 鉴权
  const accessToken = await AsyncStorage.getItem(ACCESS_TOKEN_KEY);
  // 用于 本科生/研究生 教务系统
  const credentials = LocalUser.getCredentials();

  if (accessToken) {
    config.headers.Authorization = accessToken;
    config.headers['Access-Token'] = accessToken;
  }
  if (!config.headers.Id && credentials.identifier) {
    config.headers.Id = credentials.identifier;
  }
  if (!config.headers.Cookies && credentials.cookies) {
    config.headers.Cookies = credentials.cookies;
  }
  return config;
});

export default request;
