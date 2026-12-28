import AsyncStorage from '@react-native-async-storage/async-storage';

import { RejectEnum } from '@/api/enum';
import { getApiV1LoginAccessToken } from '@/api/generate';
import { queryClient } from '@/components/query-provider';
import { configStore } from '@/lib/config-store';
import { ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY, SSO_LOGIN_COOKIE_KEY, SSO_LOGIN_USER_KEY } from '@/lib/constants';
import { get } from '@/modules/native-request';
import { Buffer } from '@craftzdog/react-native-buffer';
import { LOCAL_USER_CREDENTIAL_KEY, LOCAL_USER_INFO_KEY } from './constants';
import { CourseCache } from './course';
import { SSOlogoutAndCleanData } from './sso';
import SSOLogin, { type TwoFactorAuthCallback } from './sso-login';
import UserLogin from './user-login';

const GRADUATE_ID_PREFIX = '00000';
const CACHE_OWNER_KEY = 'academic_cache_owner';

// 本地用户信息
interface LocalUserInfo {
  type: string;
  userid: string;
  password?: string;
}

// 本地登录凭证
interface LoginCredentials {
  identifier: string; // 本科生的身份识别用 id，研究生会设置为 5 个 0
  cookies: string; // 传递给教务系统的 Cookie Raw
}

interface SSOCredentials {
  cookies: string; // 传递给统一认证的 Cookie Raw
}

export const USER_TYPE_UNDERGRADUATE = 'undergraduate'; // 本科生
export const USER_TYPE_POSTGRADUATE = 'graduate'; // 研究生

// LocalUser 维护了本地的用户模型，这样可以同时兼容研究生和本科生
// 同时，通过这个 Class 屏蔽了页面中对于用户的直接操作（如登录和检查 Cookie），这样可以不必在页面中判断用户类型
// 具体的登录逻辑，我们放在的 @/lib/user-login.ts 中做
export class LocalUser {
  private static type: string; // 用户类型
  private static userid: string; // 学号
  private static password: string; // 本科生教务密码
  private static identifier: string; // (仅本科生) 身份识别用 id，研究生会设置前导 0
  private static cookies: string; // 传递给教务系统的 Cookies
  private static sessionVersion = 0;
  public static needsGraduateLogin = false;
  private static loginTask?: Promise<void>;
  public static isLoaded = false; // 是否已经加载过用户信息

  /**
   * 从 AsyncStorage 中加载用户信息和登录凭证
   */
  public static async load(): Promise<void> {
    const localUserInfo = await AsyncStorage.getItem(LOCAL_USER_INFO_KEY);
    const localCredentials = await AsyncStorage.getItem(LOCAL_USER_CREDENTIAL_KEY);
    if (localUserInfo) {
      const userInfo = JSON.parse(localUserInfo) as LocalUserInfo;
      this.type = userInfo.type;
      this.userid = userInfo.userid;
      // 使用旧教务密码的研究生账号需要同一学号的统一认证凭据。网页登录没有本地密码。
      if (this.type === USER_TYPE_POSTGRADUATE && userInfo.password) {
        const saved = await this.getSavedSSOUser();
        this.needsGraduateLogin = saved?.account !== this.userid;
      }
      this.password = this.type === USER_TYPE_UNDERGRADUATE ? (userInfo.password ?? '') : '';
    }
    if (localCredentials) {
      const credentials = JSON.parse(localCredentials) as LoginCredentials;
      this.identifier = credentials.identifier;
      this.cookies = credentials.cookies;
    }
    this.isLoaded = true;
  }

  /**
   * 清空用户信息，这个函数会同时清除 AsyncStorage 中的信息，包含 credentials
   */
  public static async clear(): Promise<void> {
    this.sessionVersion++;
    this.needsGraduateLogin = false;
    this.loginTask = undefined;
    this.type = '';
    this.userid = '';
    this.password = '';
    this.identifier = '';
    this.cookies = '';
    this.isLoaded = false;
    await AsyncStorage.multiRemove([
      LOCAL_USER_INFO_KEY,
      LOCAL_USER_CREDENTIAL_KEY,
      ACCESS_TOKEN_KEY,
      REFRESH_TOKEN_KEY,
    ]);
  }

  // 静默登录失败时只清除会话，同一账号重新登录后可使用原有课表和偏好。
  public static async expireSession() {
    if (this.userid) {
      await AsyncStorage.setItem(CACHE_OWNER_KEY, JSON.stringify([this.type, this.userid]));
    }
    await this.clear();
    await SSOlogoutAndCleanData();
  }

  /**
   * 设置登录凭证
   * @param identifier 本科生的身份识别用 id，研究生留空会自动填充前缀
   * @param cookie 传递给教务系统的 Cookie
   */
  public static async setCredentials(identifier: string, cookie: string): Promise<void> {
    if (!this.isLoaded) {
      await this.load();
    }
    this.identifier = identifier;
    this.cookies = cookie;
    await AsyncStorage.setItem(
      LOCAL_USER_CREDENTIAL_KEY,
      JSON.stringify({
        identifier: this.identifier,
        cookies: this.cookies,
      }),
    );
  }

  /**
   * 获取用户信息
   * @returns 返回用户信息
   */
  public static getUser(): LocalUserInfo {
    return {
      type: this.type,
      userid: this.userid,
    };
  }

  /**
   * 获取登录凭证
   * @returns 返回登录凭证
   */
  public static getCredentials(): LoginCredentials {
    return {
      identifier: this.identifier,
      cookies: this.cookies,
    };
  }

  public static async getSavedSSOUser(): Promise<{ account: string; password: string } | null> {
    const raw = await AsyncStorage.getItem(SSO_LOGIN_USER_KEY);
    if (!raw) return null;
    try {
      const saved = JSON.parse(raw);
      if (
        typeof saved?.account === 'string' &&
        saved.account.trim() &&
        typeof saved.password === 'string' &&
        saved.password.trim()
      ) {
        return saved;
      }
    } catch {
      // 无法解析的账号信息视为无凭据。
    }
    return null;
  }

  public static async loginWithSSO(type: string, account: string, password: string, twoFactor?: TwoFactorAuthCallback) {
    const version = this.sessionVersion;
    const ssoCookie = await new SSOLogin().login(account, password, twoFactor);
    if (!ssoCookie) return false;
    const { credentials } = await this.verifyAcademicLogin(type, ssoCookie, account);
    if (version !== this.sessionVersion) return false;
    await this.saveAcademicLogin(type, account, credentials, { cookie: ssoCookie, password });
    return true;
  }

  public static async refreshSSO(password: string, twoFactor: TwoFactorAuthCallback) {
    const account = this.userid;
    const ssoCookie = await new SSOLogin().login(account, password, twoFactor);
    if (!ssoCookie || this.userid !== account) return false;
    await this.saveSSOUser(account, password, ssoCookie);
    return true;
  }

  public static async loginWithWebCookie(type: string, ssoCookie: string) {
    const { account, credentials } = await this.verifyAcademicLogin(type, ssoCookie);
    if (!this.userid) {
      await this.saveAcademicLogin(type, account, credentials, { cookie: ssoCookie });
    } else if (this.userid !== account || this.type !== type) {
      throw { type: RejectEnum.NativeLoginFailed, data: '网页登录账号与当前用户不一致' };
    } else {
      await AsyncStorage.setItem(SSO_LOGIN_COOKIE_KEY, ssoCookie);
    }
    return account;
  }

  private static async saveSSOUser(account: string, password: string, ssoCookie: string) {
    await AsyncStorage.multiSet([
      [SSO_LOGIN_COOKIE_KEY, ssoCookie],
      [SSO_LOGIN_USER_KEY, JSON.stringify({ account, password })],
    ]);
  }

  private static async verifyAcademicLogin(type: string, ssoCookie: string, expectedAccount?: string) {
    const graduate = type === USER_TYPE_POSTGRADUATE;
    console.log('SSO Cookie:', ssoCookie);
    const credentials = await new UserLogin().loginAcademic(ssoCookie, graduate);
    let account: string | undefined;
    if (graduate) {
      const html = await getGraduateInfo(credentials);
      if (html) account = graduateStudentId(html) ?? expectedAccount;
    } else {
      account = await getUndergraduateStudentId(credentials);
    }
    console.log('Account:', account, 'Expected:', expectedAccount);
    if (!account || (expectedAccount && account !== expectedAccount)) {
      throw { type: RejectEnum.NativeLoginFailed, data: '教务系统登录验证失败，请检查学号和学生身份' };
    }
    if (graduate) credentials.identifier = GRADUATE_ID_PREFIX + account;
    return { account, credentials };
  }

  private static async saveAcademicLogin(
    type: string,
    account: string,
    credentials: LoginCredentials,
    sso?: { cookie: string; password?: string },
  ) {
    // 先携带新教务凭据换取后端 AccessToken，失败时不修改本地已持久化的用户状态
    await getApiV1LoginAccessToken({
      headers: {
        Id: credentials.identifier,
        Cookies: credentials.cookies,
      },
    });

    const owner = await AsyncStorage.getItem(CACHE_OWNER_KEY);
    if (owner && owner !== JSON.stringify([type, account])) {
      // 切换账号时只清理旧账号业务缓存与旧 SSO 数据，保留刚换取的新 AccessToken
      await CourseCache.clear();
      queryClient.clear();
      await configStore.resetUserScoped();
      await SSOlogoutAndCleanData();
    }

    const entries: [string, string][] = [
      [LOCAL_USER_INFO_KEY, JSON.stringify({ type, userid: account })],
      [LOCAL_USER_CREDENTIAL_KEY, JSON.stringify(credentials)],
    ];
    if (sso) {
      entries.push([SSO_LOGIN_COOKIE_KEY, sso.cookie]);
      if (sso.password !== undefined) {
        entries.push([SSO_LOGIN_USER_KEY, JSON.stringify({ account, password: sso.password })]);
      }
    }
    await AsyncStorage.multiSet(entries);
    if (owner) await AsyncStorage.removeItem(CACHE_OWNER_KEY);

    this.type = type;
    this.userid = account;
    this.password = '';
    this.identifier = credentials.identifier;
    this.cookies = credentials.cookies;
    this.needsGraduateLogin = false;
    this.isLoaded = true;
  }

  public static get pendingLogin() {
    return this.loginTask;
  }

  /**
   * 调用登录函数，会内部自动判断用户类型
   */
  public static login(): Promise<void> {
    if (this.loginTask) return this.loginTask;
    const task = this.loginWithSavedCredentials().finally(() => {
      if (this.loginTask === task) this.loginTask = undefined;
    });
    this.loginTask = task;
    return task;
  }

  private static async loginWithSavedCredentials(): Promise<void> {
    if (!this.isLoaded) await this.load();
    // 本科生有教务密码时优先使用教务系统静默登录，统一认证密码仅用于 SSO。
    if (this.type === USER_TYPE_UNDERGRADUATE && this.userid && this.password) {
      const version = this.sessionVersion;
      const { id, cookies } = await new UserLogin().login(this.userid, this.password);
      if (version !== this.sessionVersion) return;
      if ((await getUndergraduateStudentId({ identifier: id, cookies })) !== this.userid) {
        throw { type: RejectEnum.NativeLoginFailed, data: '登录凭证异常，请重新登录' };
      }
      await getApiV1LoginAccessToken({ headers: { Id: id, Cookies: cookies } });
      if (version !== this.sessionVersion) return;
      await this.setCredentials(id, cookies);
      return;
    }
    const saved = await this.getSavedSSOUser();
    if (
      !saved ||
      saved.account !== this.userid ||
      (this.type !== USER_TYPE_POSTGRADUATE && this.type !== USER_TYPE_UNDERGRADUATE)
    ) {
      throw { type: RejectEnum.NativeLoginFailed, data: '请使用统一身份认证重新登录' };
    }
    await this.loginWithSSO(this.type, saved.account, saved.password);
  }

  /**
   * 检查登录凭据是否过期、本科是否串号
   * @returns 返回过期状态，失败或过期均返回 false
   */
  public static async checkCredentials(): Promise<boolean> {
    if (!this.isLoaded) {
      await this.load();
    }
    switch (this.type) {
      case USER_TYPE_UNDERGRADUATE:
        return !!this.userid && (await getUndergraduateStudentId(this.getCredentials())) === this.userid;
      case USER_TYPE_POSTGRADUATE:
        return !!(await getGraduateInfo(this.getCredentials()));
      default:
        break; // 不做任何事情
    }
    return false;
  }

  /**
   * 检查登录凭据是否过期、本科是否串号
   * @throws 如果检查失败会抛出异常
   */
  public static async checkCredentialsAndThrow(): Promise<void> {
    if (!(await this.checkCredentials())) {
      return Promise.reject({
        type: RejectEnum.NativeLoginFailed,
        data: '登录数据异常，请重试',
      });
    }
    return Promise.resolve();
  }
}

// （本科生教务系统）检查 JWCH 的 Cookie 是否有效，检查串号
async function getUndergraduateStudentId(credentials: LoginCredentials) {
  const COOKIE_CHECK_URL = 'https://jwcjwxt2.fzu.edu.cn:81/jcxx/xsxx/StudentInformation.aspx?id='; // 尝试访问学生个人信息页面
  if (!credentials.identifier || !credentials.cookies) {
    return undefined;
  }
  const resp = await get(COOKIE_CHECK_URL + credentials.identifier, {
    Referer: 'https://jwch.fzu.edu.cn',
    ORIGIN: 'https://jwch.fzu.edu.cn',
    'X-Requested-With': 'XMLHttpRequest',
    Cookie: credentials.cookies,
  });

  const str = Buffer.from(resp.data).toString('utf-8').replace(/\s+/g, '');
  return /id="ContentPlaceHolder1_LB_xh">(\d+)/.exec(str)?.[1];
}

// （研究生教务系统）检查 YJSY 的 Cookie 是否有效
async function getGraduateInfo(credentials: LoginCredentials) {
  const COOKIE_CHECK_URL = 'https://yjsglxt.fzu.edu.cn/xsgl/xsxx_show.aspx'; // 尝试访问学生个人信息页面
  if (!credentials.cookies) {
    return undefined;
  }
  const resp = await get(COOKIE_CHECK_URL, {
    REFERER: 'https://yjsy.fzu.edu.cn',
    Cookie: credentials.cookies,
  });
  const decodedText = Buffer.from(resp.data).toString('utf-8');
  if (
    resp.status !== 200 ||
    !decodedText.trim() ||
    /当前登录用户已过期|系统错误|统一门户登录|login-page-flowkey/.test(decodedText)
  ) {
    return undefined;
  }
  return decodedText;
}

function graduateStudentId(html: string) {
  const text = html.replace(/<[^>]*>|&nbsp;|\s/gi, '');
  return (
    /学号[：:]?([0-9]{6,15})(?!\d)/.exec(text)?.[1] ??
    /(?:id|name)=["'](?:[\w$]*_)?(?:lb_?|lbl_?|txt_?)?xh["'][^>]*?(?:value=["']|>\s*)(\d{6,15})\b/i.exec(html)?.[1]
  );
}

// （统一认证登录）检查 SSO 的 Cookie 是否有效
export async function checkCookieSSO(credentials: SSOCredentials) {
  const COOKIE_CHECK_URL = 'https://sso.fzu.edu.cn/login'; // 尝试访问学生个人信息页面
  if (!credentials.cookies) {
    return false;
  }
  const resp = await get(COOKIE_CHECK_URL, {
    REFERER: 'https://sso.fzu.edu.cn',
    Cookie: credentials.cookies,
  });
  if (resp.status === 200) {
    return false;
  }

  return true;
}

export async function logoutUser() {
  await CourseCache.clear(); // 清除课程缓存
  await LocalUser.clear(); // 清除本地用户
  await SSOlogoutAndCleanData(); // 清除统一身份认证会话及派生业务数据
  queryClient.clear(); // 清除网络缓存
  // 避免账号切换残留学期、订阅链接、课表配色、空教室校区偏好等数据
  await configStore.resetUserScoped();
  await AsyncStorage.removeItem(CACHE_OWNER_KEY);
}
