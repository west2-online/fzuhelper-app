import { Buffer } from '@craftzdog/react-native-buffer';
import forge from 'node-forge';

import { RejectEnum } from '@/api/enum';
import { SSO_LOGIN_SMS_URL, SSO_LOGIN_URL, SSO_LOGIN_VERIFY_SMS_CODE_URL } from '@/lib/constants';
import { get, post, postJSON } from '@/modules/native-request';

// 两步验证回调接口
export interface TwoFactorAuthCallback {
  onSmsRequired: (phone: string, tip: string, sendSms: () => Promise<void>) => Promise<string>; // 返回用户输入的验证码
}

// 用于提取 Set-Cookie 中的内容
function extractKV(raw: string, key: string): string {
  /**
   * 适用于提取 Set-Cookie 中的键值对,URL parms中的键值对
   * @param raw 字符串
   * @param name 需要提取的键名
   * @returns 键名对应的值
   **/

  // 如果传入的 raw 不是字符串，抛出错误
  if (typeof raw !== 'string') {
    throw {
      type: RejectEnum.NativeLoginFailed,
      data: 'cookie 不是字符串',
    };
  }
  const regex = new RegExp(`${key}=([^;]+)`);
  const match = raw.match(regex);

  if (!match || !match[1]) {
    throw {
      type: RejectEnum.NativeLoginFailed,
      data: 'cookie 中没有找到: ' + key,
    };
  }

  return match[1];
}

class SSOLogin {
  // 公共请求方法，使用 Native-Request 模块
  async #request(
    method: 'GET' | 'POST',
    url: string,
    headers: Record<string, string> = {},
    formData: Record<string, string> = {},
  ) {
    try {
      if (method === 'GET') {
        return await get(url, headers);
      } else {
        return await post(url, headers, formData);
      }
    } catch (error) {
      console.error('请求错误:', error);
      throw error;
    }
  }

  // 自定义 POST 方法
  async #post({
    url,
    headers = {},
    formData = {},
  }: {
    url: string;
    headers?: Record<string, string>;
    formData?: Record<string, string>;
  }) {
    const resp = this.#request('POST', url, headers, formData);
    return resp;
  }

  // 自定义 GET 方法
  async #get({ url, headers = {} }: { url: string; headers?: Record<string, string> }) {
    const resp = this.#request('GET', url, headers);
    // console.log(resp);
    return resp;
  }

  // 发送短信验证码
  async sendSmsCode(phone: string, SESSION: string): Promise<{ success: boolean; message?: string }> {
    /**
     * @param phone 手机号
     * @param SESSION 会话cookie
     * @returns 发送结果
     **/
    const { csrfKey, csrfValue } = genCSRFToken();
    try {
      const smsResp = await postJSON(
        SSO_LOGIN_SMS_URL,
        {
          'Content-Type': 'application/json',
          Cookie: `SESSION=${SESSION}`,
          'Csrf-Key': csrfKey,
          'Csrf-Value': csrfValue,
        },
        { businessNo: '0008', phone },
      );

      const smsRespData = JSON.parse(Buffer.from(smsResp.data).toString('utf-8'));

      if (smsRespData.code === 200) {
        return { success: true };
      } else if (smsRespData.code === 412) {
        return { success: false, message: '验证码发送频率过快，请等待120秒后重试' };
      } else {
        return { success: false, message: smsRespData.msg || '验证码发送失败' };
      }
    } catch (error) {
      console.error('发送验证码失败:', error);
      return { success: false, message: '验证码发送失败' };
    }
  }

  // 登录, 保存 cookie，返回并保存 cookie
  async login(account: string, password: string, twoFactorCallback?: TwoFactorAuthCallback) {
    /**
     * @param account 学号
     * @param password 密码
     * @returns 登录成功后的 cookie
     **/
    // 弹出输入提示框

    if (account === '' || password === '') {
      throw {
        type: RejectEnum.NativeLoginFailed,
        data: '账号密码不能为空',
      };
    }

    // 首先请求sso界面获得密钥
    const ssoPage = await this.#get({ url: SSO_LOGIN_URL });
    let html: string = Buffer.from(ssoPage.data).toString('utf-8');

    // 从页面中提取密钥 和 cookie的session
    const matchCroypto = html.match(/"login-croypto">(.*?)</);
    const matchExecution = html.match(/"login-page-flowkey">(.*?)</);
    if (!matchCroypto || !matchExecution) {
      throw new Error('无法从页面中提取密钥');
    }

    const croypto: string = matchCroypto[1];
    const execution: string = matchExecution[1];
    const SESSION = extractKV(ssoPage.headers['Set-Cookie'] ?? ssoPage.headers['set-cookie'], 'SESSION');

    // 构建登录数据
    const data = {
      username: account,
      type: 'UsernamePassword',
      _eventId: 'submit',
      geolocation: '',
      execution: execution,
      captcha_code: '',
      croypto: croypto,
      password: encrypt(password, croypto),
      captcha_payload: encrypt('{}', croypto),
    };

    // 发送登录请求
    let loginResp = await this.#post({
      url: SSO_LOGIN_URL,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: `SESSION=${SESSION}`,
      },
      formData: data,
    });

    // 检查是否需要两步验证
    html = Buffer.from(loginResp.data).toString('utf-8');
    if (html.includes('<p id="current-login-type">smsLogin</p>')) {
      // 提取手机号 <p id="phone-number">***********</p>
      // 提取提示 <p id="second-auth-tip">您正在使用非校内ip登录，请进行手机验证以保障您的账号安全</p>
      const phone = html.match(/<p id="phone-number">(.*?)<\/p>/)?.[1] || null;
      const tip = html.match(/<p id="second-auth-tip">(.*?)<\/p>/)?.[1] || '请进行手机验证以保障您的账号安全';

      if (!phone) {
        throw {
          type: RejectEnum.NativeLoginFailed,
          data: '需要进行手机验证，但未找到手机号',
        };
      }

      // 如果没有提供两步验证回调，则抛出错误
      if (!twoFactorCallback) {
        throw {
          type: RejectEnum.NativeLoginFailed,
          data: '请重新登录并完成统一身份认证短信验证',
        };
      }

      // 创建发送验证码的函数
      const sendSms = async () => {
        const sendResult = await this.sendSmsCode(phone, SESSION);
        if (!sendResult.success) {
          throw {
            type: RejectEnum.NativeLoginFailed,
            data: sendResult.message || '验证码发送失败',
          };
        }
      };

      // 调用回调获取用户输入的验证码
      const userInputCode = await twoFactorCallback.onSmsRequired(phone, tip, sendSms);
      if (!userInputCode) {
        console.log('用户取消了验证码输入');
        return ''; // 返回空字符串表示用户取消
      }

      // 验证验证码
      const { csrfKey, csrfValue } = genCSRFToken();
      const verifyResp = await postJSON(
        SSO_LOGIN_VERIFY_SMS_CODE_URL,
        {
          'Content-Type': 'application/json',
          Cookie: `SESSION=${SESSION}`,
          'Csrf-Key': csrfKey,
          'Csrf-Value': csrfValue,
        },
        { phone, token: userInputCode, delete: 'false', trustDevice: 'false' },
      );

      const respData = JSON.parse(Buffer.from(verifyResp.data).toString('utf-8'));
      if (respData.code !== 200) {
        throw {
          type: RejectEnum.NativeLoginFailed,
          data: respData.msg || '验证码验证失败',
        };
      }
      // 接着完成登录流程
      loginResp = await this.#post({
        url: SSO_LOGIN_URL,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Cookie: `SESSION=${SESSION}`,
        },
        formData: {
          username: account,
          password: userInputCode,
          type: 'smsLogin',
          _eventId: 'submit',
          geolocation: '',
          execution: execution,
          captcha_code: '',
          trustDevice: 'false',
        },
      });
    }
    // 验证完成，检查登录是否成功
    let SOURCEID_TGC: string;
    try {
      SOURCEID_TGC = extractKV(loginResp.headers['Set-Cookie'] ?? loginResp.headers['set-cookie'], 'SOURCEID_TGC');
      console.log('登录成功, SOURCEID_TGC:', SOURCEID_TGC);
    } catch {
      throw {
        type: RejectEnum.NativeLoginFailed,
        data: '登录失败，请检查账号密码是否正确',
      };
    }

    const cookies = `SOURCEID_TGC=${SOURCEID_TGC}`;

    return cookies;
  }

  // 获取学习空间的token
  async getStudyToken(ssoCookie: string) {
    /**
     * @param ssoCookie 登录SSO后的cookie
     * @returns 学习空间的token
     **/
    if (ssoCookie === '') {
      throw {
        type: RejectEnum.NativeLoginFailed,
        data: 'SSOcookie不能为空,请先登录',
      };
    }

    let cookie = ssoCookie;
    let resp;
    try {
      // 重定向1
      resp = await this.#get({
        url: 'https://sso.fzu.edu.cn/oauth2.0/authorize?response_type=code&client_id=wlwxt&redirect_uri=http://aiot.fzu.edu.cn/api/admin/sso/getIbsToken',
        headers: {
          Cookie: cookie,
        },
      });

      const SESSION = extractKV(resp.headers['Set-Cookie'], 'SESSION');
      cookie += `; SESSION=${SESSION}`;
      console.log('重定向1:', resp.headers);

      // 进行后续四次重定向
      for (let i = 0; i < 4; i++) {
        resp = await this.#get({
          url: resp.headers.Location,
          headers: {
            Cookie: cookie,
            'User-Agent':
              'Mozilla/5.0 (iPad; CPU OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 appId/cn.edu.fzu.fdxypa appScheme/kysk-fdxy-app hengfeng/fdxyappzs appType/2 ruijie-facecamera',
          },
        });
        console.log(`重定向${i + 2}:`, resp.headers);
      }
    } catch (error) {
      console.error('无法从SSO登录到学习空间:', error);
      throw {
        type: RejectEnum.NativeLoginFailed,
        data: '无法从SSO登录到学习空间',
      };
    }

    // 从最后一次重定向中提取token
    const token = extractKV(resp.headers.Location, 'token');
    console.log('提取到的token:', token);
    return token;
  }

  // 获得公寓报修的cookie
  // 暂时无用，目前直接在webview中打开报修页面
  async getDomitoryRepairCookie(ssoCookie: string) {
    /**
     * @param ssoCookie 登录SSO后的cookie
     * @returns 公寓报修的cookie
     */

    if (ssoCookie === '') {
      throw {
        type: RejectEnum.NativeLoginFailed,
        data: 'SSOcookie不能为空,请先登录',
      };
    }

    let resp;
    let cookie; // 用于保存公寓报修cookie
    try {
      // 通过统一认证访问“宿舍报修”页面
      resp = await this.#get({
        url: 'https://sso.fzu.edu.cn/login?service=http:%2F%2Fehall.fzu.edu.cn%2Fssfw%2Fsys%2Fswmssbxapp%2F*default%2Findex.do',
        headers: {
          Cookie: ssoCookie,
        },
      });
      // 返回重定向后的url，这个url就是“宿舍报修”页面的url,访问该url不需要携带cookie，通过url路径中的ticket作为凭证
      resp = await this.#get({
        url: resp.headers.Location,
      });
      // 访问后会有返回一个_WEU的cookie,后续的流程都用到这个cookie
      const WEU = extractKV(resp.headers['Set-Cookie'], '_WEU');
      cookie = `_WEU=${WEU}`;

      // 第一次更新cookie
      resp = await this.#get({
        url: 'http://ehall.fzu.edu.cn/ssfw/sys/emappagelog/config/swmssbxapp.do',
        headers: {
          Cookie: cookie,
        },
      });
      console.log('第一次更新cookie:', resp.headers);
      console.log('响应体', JSON.parse(Buffer.from(resp.data).toString('utf-8')));

      // 第二次更新cookie
      resp = await this.#post({
        url: 'http://ehall.fzu.edu.cn/ssfw/sys/xgutilapp/MobileCommon/getSelRoleConfig.do',
        headers: {
          Cookie: cookie,
        },
        formData: {
          data: '{"APPID":"4970001248812463","APPNAME":"swmssbxapp"}',
        },
      });
      cookie = `_WEU=${extractKV(resp.headers['Set-Cookie'], '_WEU')}`;
      console.log('第二次更新cookie:', resp.headers);
      console.log('响应体', JSON.parse(Buffer.from(resp.data).toString('utf-8')));

      // 这登录真是糖丸了，最后一次更新cookie
      resp = await this.#post({
        url: 'http://ehall.fzu.edu.cn/ssfw/sys/xgutilapp/MobileCommon/getMenuInfo.do',
        headers: {
          Cookie: cookie,
        },
        formData: { data: '{"APPID":"4970001248812463","APPNAME":"swmssbxapp"}' },
      });
      cookie = `_WEU=${extractKV(resp.headers['Set-Cookie'], '_WEU')}`;
      console.log('第三次更新cookie:', resp.headers);
      console.log('响应体', JSON.parse(Buffer.from(resp.data).toString('utf-8')));

      return cookie;
    } catch (error) {
      console.error('无法从SSO登录到公寓报修:', error);
      throw {
        type: RejectEnum.NativeLoginFailed,
        data: '无法从SSO登录到公寓报修',
      };
    }
  }

  // 获取一卡通系统的token
  async getYKTAuth(ssoCookie: string) {
    /**
     * @param ssoCookie 登录SSO后的cookie
     * @returns 一卡通系统的token
     */
    if (ssoCookie === '') {
      throw {
        type: RejectEnum.NativeLoginFailed,
        data: 'SSOcookie不能为空,请先登录',
      };
    }

    let cookie = ssoCookie;
    let resp;
    try {
      resp = await this.#get({
        url: 'https://sso.fzu.edu.cn/login?service=https%3A%2F%2Fxcx.fzu.edu.cn%2Fberserker-auth%2Fcas%2Flogin%2FruiJie%3FtargetUrl%3Dhttps%253A%252F%252Fxcx.fzu.edu.cn%252Fberserker-base%252Fredirect%253FappId%253D16%2526nodeId%253D15%2526type%253Dapp',
        headers: {
          Cookie: cookie,
        },
      });

      const SESSION = extractKV(resp.headers['Set-Cookie'], 'SESSION');
      cookie += `; SESSION=${SESSION}`;
      console.log('重定向1:', resp.headers);

      resp = await this.#get({
        url: resp.headers.Location,
        headers: {
          Cookie: cookie,
        },
      });

      console.log('重定向2:', resp.headers);
    } catch (error) {
      console.error('无法从SSO登录到一卡通系统:', error);
      throw {
        type: RejectEnum.NativeLoginFailed,
        data: '无法从SSO登录到一卡通系统',
      };
    }
    return extractKV(resp.headers.Location, 'synjones-auth');
  }
}

function encrypt(raw_password: string, keyBase64: string): string {
  /**
   * @param raw_password 待加密的密码
   * @param key 认证页获得的base64编码的加密密钥
   * @returns 加密后的密码（base64格式）
   *
   * 密码加密过程（AES-ECB + PKCS#7 + Base64）：
   * 1. 从认证页面获取 base64 格式的密钥
   * 2. 将密钥解码成 bytes 格式
   * 3. 对明文密码进行 AES-ECB 加密（PKCS#7 填充）
   * 4. 将加密结果 Base64 编码后返回
   **/
  // 解码 base64 格式的密钥
  const key = forge.util.decode64(keyBase64);

  // 通过 AES 加密明文密码，使用 ECB 模式和 PKCS7 填充
  const cipher = forge.cipher.createCipher('AES-ECB', key);
  cipher.start();
  cipher.update(forge.util.createBuffer(raw_password, 'utf8'));
  if (!cipher.finish()) {
    throw {
      type: RejectEnum.NativeLoginFailed,
      data: '密码加密失败',
    };
  }
  // 返回 base64 编码格式的加密后密码
  return forge.util.encode64(cipher.output.getBytes());
}

function genCSRFToken(): { csrfKey: string; csrfValue: string } {
  /**
   * 生成 CSRF token
   * @returns { key: 原始32位随机字符串, csrfValue: 计算得到的 CSRF token }
   */
  // 随机生成32位字符串 A-a-0-9
  const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let csrfKey = '';
  for (let i = 0; i < 32; i++) {
    csrfKey += characters.charAt(Math.floor(Math.random() * characters.length));
  }

  // 把字符串转为 base64
  const base64Key = Buffer.from(csrfKey, 'utf-8').toString('base64');
  // 把 base64 斩断组合 -> 前一半 + 原base64字符串 + 后一半
  const halfLength = Math.floor(base64Key.length / 2);
  const tokenData = base64Key.substring(0, halfLength) + base64Key + base64Key.substring(halfLength);

  // 对组合 base64 求 MD5
  const md5 = forge.md.md5.create();
  md5.update(tokenData, 'utf8');
  const csrfValue = md5.digest().toHex();

  return { csrfKey, csrfValue };
}

export default SSOLogin;
