import { RejectEnum } from '@/api/enum';
import {
  ACCESS_TOKEN_KEY,
  JWCH_COOKIES_DOMAIN,
  SSO_LOGIN_COOKIE_DOMAIN,
  SSO_LOGIN_URL,
  YJSY_COOKIES_DOMAIN,
} from '@/lib/constants';
import { get, post } from '@/modules/native-request';
import { type RejectError } from '@/types/reject-error';
import { md5 } from '@/utils/crypto';
import { Buffer } from '@craftzdog/react-native-buffer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

// 用于提供类型检查，本文件中所有的 throw 和 Promise.reject 都应该使用这个保证类型安全
function rejectWith(obj: RejectError) {
  return Promise.reject(obj);
}

// const 只会使变量的引用不可变，但不代表变量的内容（如对象或数组）也是不可变的，因此需要补一个 as const
// 本科生教务系统
const JWCH_URLS = {
  LOGIN_CHECK: 'https://jwcjwxt2.fzu.edu.cn:82/logincheck.asp',
  VERIFY_CODE: 'https://jwcjwxt2.fzu.edu.cn:82/plus/verifycode.asp',
  SSO_LOGIN: 'https://jwcjwxt2.fzu.edu.cn/Sfrz/SSOLogin',
  LOGIN_CHECK_XS: 'https://jwcjwxt2.fzu.edu.cn:81/loginchk_xs.aspx',
} as const;

const DEFAULT_HEADERS_UNDERGRADUATE: Record<string, string> = {
  REFERER: 'https://jwch.fzu.edu.cn',
  ORIGIN: 'https://jwch.fzu.edu.cn',
  'X-Requested-With': 'XMLHttpRequest',
};

// (本科生教务系统) 自动验证码识别服务地址
const URL_AUTO_VALIDATE = 'https://fzuhelper.west2.online/api/v1/user/validate-code';

const GRADUATE_SERVICE = YJSY_COOKIES_DOMAIN + '/cas/rjlogin.aspx';
const UNDERGRADUATE_SERVICE = 'https://jwcjwxt2.fzu.edu.cn:83/';
const JWCH_ORIGIN = 'https://jwcjwxt2.fzu.edu.cn';
const JWCH_ORIGINS = new Set([
  JWCH_ORIGIN,
  JWCH_ORIGIN + ':82',
  new URL(UNDERGRADUATE_SERVICE).origin,
  JWCH_COOKIES_DOMAIN,
]);

// native-request 会合并多个 Set-Cookie。只有后接键值对的逗号才是分隔符。
function updateCookies(jar: Map<string, string>, raw: string = '') {
  for (const entry of raw.split(/,\s*(?=[^\s;,=]+=)/)) {
    const pair = entry.split(';', 1)[0];
    const index = pair.indexOf('=');
    if (index < 1) continue;
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1);
    if (!value || /;\s*max-age=0(?:;|$)/i.test(entry)) jar.delete(name);
    else jar.set(name, value);
  }
}

function cookieHeader(jar: Map<string, string>) {
  return Array.from(jar, ([name, value]) => `${name}=${value}`).join('; ');
}

// CAS 的 service 是教务系统接收 ticket 的地址，统一认证 Cookie 仅发往认证域名。
async function getTicketUrl(service: string, ssoCookie: string) {
  const cookies = new Map<string, string>();
  updateCookies(cookies, ssoCookie);
  let url = new URL(SSO_LOGIN_URL + '?service=' + encodeURIComponent(service));
  for (let i = 0; i < 5; i++) {
    const { headers } = await get(url.href, { Cookie: cookieHeader(cookies) });
    updateCookies(cookies, headers['Set-Cookie'] ?? headers['set-cookie']);
    const location = headers.Location ?? headers.location;
    if (!location) break;
    url = new URL(location, url.href);
    if (url.origin === SSO_LOGIN_COOKIE_DOMAIN) continue;
    if (url.origin + url.pathname === service && url.searchParams.get('ticket')) return url;
    break;
  }
  return rejectWith({
    type: RejectEnum.NativeLoginFailed,
    data: '统一身份认证未返回有效的教务登录票据',
  });
}

// 这个 UserLogin 同时支持本科生和研究生的登录逻辑。其中本科生登录逻辑较为复杂，研究生的比较简单
class UserLogin {
  #cookies = new Map<string, string>();

  #setCookies(raw: string) {
    updateCookies(this.#cookies, raw);
  }

  #getCookies() {
    return cookieHeader(this.#cookies);
  }

  clearCookies() {
    this.#cookies.clear();
  }

  #responseToString(response: Uint8Array) {
    return Buffer.from(response).toString('utf-8').replace(/\s+/g, '');
  }

  // 解析错误 alert
  #parseErrors(data: string): string | null {
    const alertRegex = /<script[^>]*>\s*alert\(['"](.+?)['"]\);[^>]*\s*<\/script>/;
    const match = data.match(alertRegex);
    if (match) {
      return match[1];
    }
    return null;
  }

  async #get(url: string, headers: Record<string, string>) {
    const { data, headers: resHeaders } = await get(url, headers);

    this.#setCookies(resHeaders['Set-Cookie'] ?? resHeaders['set-cookie']);

    return data;
  }

  async #post(url: string, headers: Record<string, string>, formData: Record<string, string>) {
    const { data, headers: resHeaders } = await post(url, headers, formData);

    this.#setCookies(resHeaders['Set-Cookie'] ?? resHeaders['set-cookie']);

    return { data: data, headers: resHeaders };
  }

  // 获取验证码（仅限本科生教务系统，研究生教务系统没有验证码）
  async getCaptcha(): Promise<Uint8Array> {
    return await this.#get(JWCH_URLS.VERIFY_CODE, DEFAULT_HEADERS_UNDERGRADUATE);
  }

  // （本科生教务系统）执行 logincheck.asp 操作
  async #loginCheck(username: string, password: string, captcha: string) {
    const headers = {
      ...DEFAULT_HEADERS_UNDERGRADUATE,
      Cookie: this.#getCookies(),
    };
    const formData = {
      muser: username,
      passwd: await md5(password, 16),
      Verifycode: captcha,
    };

    const { data: _data, headers: resHeaders } = await this.#post(JWCH_URLS.LOGIN_CHECK, headers, formData);
    if (!_data) {
      return rejectWith({
        type: RejectEnum.NativeLoginFailed,
        data: '接收到数据为空',
      });
    }

    const data = this.#responseToString(_data);
    // 如果验证出错，这里不会 302 跳转，而是返回一个带有 alert 的页面
    if (!resHeaders.Location) {
      const result = this.#parseErrors(data);
      // 本科教务系统如果输错账号（比如输成身份证），没有 302 也没有 alert
      return rejectWith({
        type: RejectEnum.NativeLoginFailed,
        data: result ?? '请确认账号是否为正确的学号',
      });
    }

    const token = /token=(.*?)&/.exec(data)?.[1];
    const id = /id=(.*?)&/.exec(data)?.[1];
    const num = /num=(.*?)&/.exec(data)?.[1];

    if (!token || !id || !num) {
      return rejectWith({
        type: RejectEnum.NativeLoginFailed,
        data: '教务处未返回有效 Token\n可能原因: 验证码识别失败，教务处正在进行维护',
      });
    }

    return { token, id, num };
  }

  // (本科生教务系统) 执行 SSOLogin 操作
  async #ssoLogin(token: string) {
    const headers = {
      ...DEFAULT_HEADERS_UNDERGRADUATE,
      // Cookie: this.#getCookies(),
    };
    const { data: _data } = await this.#post(JWCH_URLS.SSO_LOGIN, headers, { token });
    const data = JSON.parse(this.#responseToString(_data));

    // {"code":200,"info":"登录成功","data":{}}
    if (data.code !== 200) {
      return rejectWith({
        type: RejectEnum.NativeLoginFailed,
        data: '教务处服务器 SSOLogin 失败\n可能原因：账号冲突，教务处正在进行维护',
      });
    }

    return true;
  }

  // (本科生教务系统) 完成登录
  async #finishLogin(id: string, num: string) {
    // 下面这里理论上有个 ssologin=cas 的参数，但是不传也没事，这里和官方流程有差异，以后下掉传统登录方法以后要改对 —— baoshuo, 20261228
    const reqUrl = `${JWCH_URLS.LOGIN_CHECK_XS}?id=${id}&num=${num}&ssourl=https://jwcjwxt2.fzu.edu.cn&hosturl=https://jwcjwxt2.fzu.edu.cn:81&ssologin=`;
    const headers = {
      REFERER: 'https://jwcjwxt2.fzu.edu.cn/',
      Cookie: this.#getCookies(),
    };

    const _data = await this.#get(reqUrl, headers);
    const data = this.#responseToString(_data);
    const resId = /index\?id=(.*?)&/.exec(data)?.[1];

    console.log('Finish login response data:', data, resId);

    if (!resId) {
      return rejectWith({
        type: RejectEnum.NativeLoginFailed,
        data: '教务系统用户 ID 获取失败\n可能原因：账号冲突，教务处正在进行维护',
      });
    }

    return { id: resId };
  }

  // (本科生教务系统) 自动验证码识别
  async autoVerifyCaptcha(data: Uint8Array) {
    const accessToken = await AsyncStorage.getItem(ACCESS_TOKEN_KEY);
    const response = await axios.request({
      url: URL_AUTO_VALIDATE,
      method: 'POST',
      headers: {
        'Access-Token': accessToken,
        Authorization: accessToken,
      },
      data: {
        image: `data:image/png;base64,${btoa(String.fromCharCode(...data))}`,
      },
    });

    if (!response.data.data) {
      console.error('自动验证码识别失败,HTTP JSON:', JSON.stringify(response.data));
      return rejectWith({
        type: RejectEnum.NativeLoginFailed,
        data: '自动验证码识别失败',
      });
    }

    return response.data.data;
  }

  async loginAcademic(ssoCookie: string, graduate: boolean) {
    console.log('Starting academic login, graduate:', graduate);
    const service = graduate ? GRADUATE_SERVICE : UNDERGRADUATE_SERVICE;
    let url = await getTicketUrl(service, ssoCookie);
    console.log('Initial ticket URL:', url.href);
    this.clearCookies();
    let identifier = '';
    let prevOrigin = '';
    for (let i = 0; i < 8; i++) {
      if (graduate ? url.origin !== YJSY_COOKIES_DOMAIN : !JWCH_ORIGINS.has(url.origin)) {
        return rejectWith({
          type: RejectEnum.NativeLoginFailed,
          data: '教务系统登录跳转地址异常',
        });
      }
      const reqHeaders: Record<string, string> = { Cookie: this.#getCookies() };
      if (!graduate && prevOrigin) reqHeaders.Referer = prevOrigin + '/';
      const response = await get(url.href, reqHeaders);
      prevOrigin = url.origin;
      const { headers } = response;
      this.#setCookies(headers['Set-Cookie'] ?? headers['set-cookie']);
      const location = headers.Location ?? headers.location;
      if (!location) {
        if (response.status === 200 && (graduate || identifier) && this.#cookies.size) {
          return { identifier, cookies: this.#getCookies() };
        }
        break;
      }
      url = new URL(location, url.href);
      if (!graduate) {
        const token = url.searchParams.get('token');
        const id = url.searchParams.get('id');
        const num = url.searchParams.get('num');
        console.log('Target URL:', url.href, '\n  Token:', token, 'ID:', id, 'Num:', num);
        if (token && id && num) {
          await this.#ssoLogin(token);
          const result = await this.#finishLogin(id, num);
          console.log('Finished login result:', result);
          return { identifier: result.id, cookies: this.#getCookies() };
        } else if (id && !num && !identifier) {
          identifier = id;
        }
      }
      // 研究生首页会清除认证 Cookie，回调跳转到首页时教务会话已建立。
      if (graduate && url.origin === YJSY_COOKIES_DOMAIN && url.pathname.toLowerCase() === '/index.aspx') {
        return { identifier, cookies: this.#getCookies() };
      }
    }
    return rejectWith({
      type: RejectEnum.NativeLoginFailed,
      data: '教务系统登录失败，请检查学生身份是否正确',
    });
  }

  async login(username: string, password: string, _captcha?: string) {
    // 本科生
    let captcha: string;
    if (!_captcha) {
      const captchaImage = await this.getCaptcha();
      captcha = await this.autoVerifyCaptcha(captchaImage);
      console.log('auto verify captcha result:', captcha);
    } else {
      captcha = _captcha;
    }
    const { token, id: id0, num } = await this.#loginCheck(username, password, captcha);
    await this.#ssoLogin(token);
    const { id } = await this.#finishLogin(id0, num);

    return {
      id,
      cookies: this.#getCookies(),
    };
  }
}

export default UserLogin;
