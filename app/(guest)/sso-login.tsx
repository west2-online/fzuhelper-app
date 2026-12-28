import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Platform, StyleSheet, TouchableOpacity, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { toast } from 'sonner-native';

import PageContainer from '@/components/page-container';
import SmsVerificationModal from '@/components/sms-verification-modal';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';

import AgreementCheckbox, { AgreementCheckboxRef } from '@/components/agreement-checkbox';
import { useRedirectWithoutHistory } from '@/hooks/useRedirectWithoutHistory';
import { useSafeResponseSolve } from '@/hooks/useSafeResponseSolve';
import type { TwoFactorAuthCallback } from '@/lib/sso-login';
import { LocalUser, USER_TYPE_POSTGRADUATE, USER_TYPE_UNDERGRADUATE } from '@/lib/user';
import { pushToWebViewNormal } from '@/lib/webview';
import BuglyModule from '@/modules/bugly';
import { checkAndroidUpdate, showAndroidUpdateDialog } from '@/utils/android-update';

const URL_FORGET_PASSWORD = 'https://idself.fzu.edu.cn/public/client/phone/retrieve';

const UnifiedLoginPage: React.FC = () => {
  const redirect = useRedirectWithoutHistory();
  const { graduate, redirectPath } = useLocalSearchParams<{ graduate?: string; redirectPath?: string }>();
  const [current] = useState(() => LocalUser.getUser());
  const [isPostGraduate, setIsPostGraduate] = useState(
    current.userid ? current.type === USER_TYPE_POSTGRADUATE : graduate === 'true',
  );
  const [account, setAccount] = useState(current.userid || '');
  const [accountPassword, setAccountPassword] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isBackUpEnabled, setIsBackUpEnabled] = useState(false); // 是否启用网页登录
  const [smsModalVisible, setSmsModalVisible] = useState(false);
  const [smsPhone, setSmsPhone] = useState('');
  const [smsTip, setSmsTip] = useState('');
  const [smsSendFunction, setSmsSendFunction] = useState<(() => Promise<void>) | null>(null);
  const { handleError } = useSafeResponseSolve();
  const smsCodeResolve = useRef<((code: string) => void) | null>(null);
  const agreementRef = useRef<AgreementCheckboxRef>(null);

  useEffect(() => {
    if (current.userid) return;
    LocalUser.getSavedSSOUser().then(saved => {
      if (saved) setAccount(value => value || saved.account);
    });
    // 安卓检查更新
    if (Platform.OS === 'android') {
      checkAndroidUpdate(handleError, { onUpdate: data => showAndroidUpdateDialog(data) });
    }
  }, [current.userid, handleError]);

  // 处理短信验证码确认
  const handleSmsConfirm = useCallback((code: string) => {
    if (smsCodeResolve.current) {
      smsCodeResolve.current(code);
      smsCodeResolve.current = null;
    }
    setSmsModalVisible(false);
  }, []);

  // 处理短信验证码取消
  const handleSmsClose = useCallback(() => {
    if (smsCodeResolve.current) {
      smsCodeResolve.current(''); // 返回空字符串表示取消
      smsCodeResolve.current = null;
    }
    setSmsModalVisible(false);
  }, []);

  // 处理SSO登录逻辑
  const handleSSOLogin = useCallback(async () => {
    // 两步验证回调
    const twoFactorCallback: TwoFactorAuthCallback = {
      onSmsRequired: async (phone: string, tip: string, sendSms: () => Promise<void>) => {
        return new Promise<string>(resolve => {
          setSmsPhone(phone);
          setSmsTip(tip);
          setSmsSendFunction(() => sendSms); // 保存发送验证码函数
          smsCodeResolve.current = resolve;
          setSmsModalVisible(true);
        });
      },
    };

    try {
      const type = isPostGraduate ? USER_TYPE_POSTGRADUATE : USER_TYPE_UNDERGRADUATE;
      const success = current.userid
        ? await LocalUser.refreshSSO(accountPassword, twoFactorCallback)
        : await LocalUser.loginWithSSO(type, account.trim(), accountPassword, twoFactorCallback);
      if (!success) return false;

      if (Platform.OS === 'android' || (Platform.OS as string) === 'harmony') {
        BuglyModule.setUserId(account.trim());
      }
      if (current.userid && redirectPath === '/toolbox/learning-center') {
        router.replace('/toolbox/learning-center');
      } else if (current.userid && redirectPath === '/toolbox/domitory-repair') {
        router.replace('/toolbox/domitory-repair');
      } else if (current.userid && router.canGoBack()) {
        router.back();
      } else {
        redirect('/(tabs)');
      }
      return true;
    } catch (error: any) {
      if (!current.userid) await LocalUser.clear();
      const data = handleError(error) as { code: string; message?: string; msg?: string };
      if (data) Alert.alert('请求失败', data.code + ': ' + (data.message ?? data.msg));
      return false;
    } finally {
      setIsLoggingIn(false);
    }
  }, [account, accountPassword, current.userid, handleError, isPostGraduate, redirect, redirectPath]);

  // 忘记密码
  const openForgetPassword = useCallback(() => {
    Alert.alert('重置密码', '您即将前往重置统一身份认证系统密码', [
      { text: '取消', style: 'cancel' },
      { text: '确认', onPress: () => pushToWebViewNormal(URL_FORGET_PASSWORD, '重置密码') },
    ]);
  }, []);

  // 打开网页登录
  const openWebLogin = useCallback(() => {
    Alert.alert(
      '网页登录',
      '网页登录仅作为备用方案，请优先使用统一身份认证登录。\n\n如果您在统一身份认证登录时遇到问题，可以尝试网页登录。',
      [
        { text: '取消', style: 'cancel' },
        {
          text: '继续',
          onPress: () =>
            router.push({
              pathname: '/(guest)/webview-sso-login',
              params: { graduate: String(isPostGraduate), redirectPath },
            }),
        },
      ],
    );
  }, [isPostGraduate, redirectPath]);

  // 处理登录逻辑
  const handleLogin = useCallback(async () => {
    agreementRef.current?.checkAgreement(async () => {
      if (!account.trim()) {
        toast.error('请输入学号');
        return;
      }
      if (!accountPassword) {
        toast.error('请输入密码');
        return;
      }

      setIsLoggingIn(true); // 禁用按钮

      const isSSOLoginSuccess = await handleSSOLogin();
      if (!isSSOLoginSuccess) {
        setIsBackUpEnabled(true);
        toast.warning('统一身份认证登录失败，请尝试使用网页登录');
      }
    });
  }, [account, accountPassword, handleSSOLogin]);

  return (
    <>
      <Stack.Screen options={{ title: '登录', headerShown: !!current.userid }} />
      <PageContainer>
        <SafeAreaView style={styles.flex} edges={current.userid ? ['bottom', 'left', 'right'] : undefined}>
          <KeyboardAwareScrollView
            className="h-full"
            contentContainerStyle={styles.scrollViewContent}
            keyboardShouldPersistTaps="handled"
          >
            <View className="flex-1 justify-between px-6 py-3">
              {/* 左上角标题 */}
              <View className="ml-1 mt-14">
                <Text className="mb-2 text-4xl font-bold">{isPostGraduate ? '研究生' : '本科生'}登录</Text>
                <Text className="text-lg text-text-secondary">综合性最强的福大校内APP</Text>
              </View>

              {/* 页面内容 */}
              <View className="mt-4 items-center justify-center gap-4">
                {/* 用户名输入框 */}
                <Input
                  value={account}
                  editable={!current.userid && !isLoggingIn}
                  onChangeText={setAccount}
                  placeholder="请输入学号"
                  className="w-full px-1 py-3"
                />

                {/* 密码输入框 */}
                <Input
                  value={accountPassword}
                  onChangeText={setAccountPassword}
                  placeholder="请输入统一身份认证密码"
                  secureTextEntry
                  className="w-full px-1 py-3"
                />

                {/* 登录按钮 */}
                <TouchableOpacity
                  onPress={isLoggingIn ? undefined : handleLogin}
                  activeOpacity={0.7}
                  disabled={isLoggingIn}
                  className={`mb-6 mt-12 w-full items-center justify-center rounded-4xl py-3 ${
                    isLoggingIn ? 'bg-gray-400' : 'bg-primary'
                  }`}
                >
                  <Text className="text-lg font-bold text-white">{isLoggingIn ? '登录中...' : '登 录'}</Text>
                </TouchableOpacity>

                <View className="w-full flex-row justify-between px-2">
                  {isBackUpEnabled && (
                    <Text className="text-primary" onPress={openWebLogin}>
                      遇到问题？网页登录
                    </Text>
                  )}

                  {!current.userid && (
                    <Text
                      disabled={isLoggingIn}
                      className="text-text-secondary"
                      onPress={() => setIsPostGraduate(!isPostGraduate)}
                    >
                      {isPostGraduate ? '本科生登录' : '研究生登录'}
                    </Text>
                  )}

                  <Text className="items-end text-primary" onPress={openForgetPassword}>
                    重置密码
                  </Text>
                </View>

                {/* 公告栏 */}
                <View className="mt-10 w-full px-1">
                  <Text className="my-2 text-lg font-bold text-text-secondary">友情提示</Text>
                  <Text className="text-base text-text-secondary">
                    1. 统一身份认证平台为福州大学统一登录系统，可用于登录图书馆、一码通、智汇福大等平台。
                  </Text>
                  <Text className="text-base text-text-secondary">2. 新生可使用身份证号作为登录账号。</Text>
                  <Text className="text-base text-text-secondary">
                    3.
                    教务系统现已升级，请使用统一身份认证平台密码登录。如登录异常，可能是教务系统正在维护，可稍后再试或连接校园网后尝试登录。
                  </Text>
                  {Platform.OS === 'ios' && (
                    <Text className="text-base text-text-secondary">
                      4. 受 iOS
                      网络策略影响，首次启动可能无法获取验证码，可点击重新获取。如您意外拒绝了网络访问权限，需要手动前往设置打开。
                    </Text>
                  )}
                </View>
              </View>

              {/* 底部协议 */}
              <AgreementCheckbox ref={agreementRef} />
            </View>
          </KeyboardAwareScrollView>
        </SafeAreaView>

        {/* 短信验证码模态框 */}
        <SmsVerificationModal
          visible={smsModalVisible}
          phone={smsPhone}
          tip={smsTip}
          onClose={handleSmsClose}
          onConfirm={handleSmsConfirm}
          onSendSms={smsSendFunction || (async () => {})}
        />
      </PageContainer>
    </>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scrollViewContent: {
    flexGrow: 1,
  },
});

export default UnifiedLoginPage;
