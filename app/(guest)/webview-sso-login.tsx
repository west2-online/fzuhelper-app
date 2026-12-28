import Loading from '@/components/loading';
import PageContainer from '@/components/page-container';
import { useRedirectWithoutHistory } from '@/hooks/useRedirectWithoutHistory';
import { useSafeResponseSolve } from '@/hooks/useSafeResponseSolve';
import { SSO_LOGIN_COOKIE_DOMAIN, SSO_LOGIN_URL } from '@/lib/constants';
import { LocalUser, USER_TYPE_POSTGRADUATE, USER_TYPE_UNDERGRADUATE } from '@/lib/user';
import BuglyModule from '@/modules/bugly';
import CookieManager from '@preeternal/react-native-cookie-manager';
import { type Href, Stack, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { toast } from 'sonner-native';

export default function WebSSOLoginPage() {
  const router = useRouter();
  const navigation = useNavigation();
  const redirect = useRedirectWithoutHistory();
  const { handleError } = useSafeResponseSolve();
  const { graduate, redirectPath } = useLocalSearchParams<{
    graduate: string;
    redirectPath?: string;
  }>();
  const [current] = useState(() => LocalUser.getUser());
  const [ready, setReady] = useState(false);
  const processing = useRef(false);
  const headerHeight = useHeaderHeight();

  useEffect(() => {
    const prepare = async () => {
      // 清理统一认证会话，避免网页自动使用其他账号。
      for (const name of ['SOURCEID_TGC', 'SESSION']) {
        if (Platform.OS === 'ios') {
          await CookieManager.clearByName(SSO_LOGIN_COOKIE_DOMAIN, name, true);
        } else {
          await CookieManager.setFromResponse(SSO_LOGIN_COOKIE_DOMAIN, name + '=; Path=/; Max-Age=0; Secure');
        }
      }
      setReady(true);
    };
    prepare().catch(() => {
      toast.error('无法初始化网页登录');
      router.back();
    });
  }, [router]);

  // 处理 WebView 的导航状态变化
  const handleNavigationStateChange = useCallback(async () => {
    if (processing.current) return;
    processing.current = true;
    try {
      const cookies = await CookieManager.get(SSO_LOGIN_URL, Platform.OS === 'ios');
      const tgc = cookies.SOURCEID_TGC?.value;
      if (!tgc) {
        processing.current = false;
        return;
      }
      const type = graduate === 'true' ? USER_TYPE_POSTGRADUATE : USER_TYPE_UNDERGRADUATE;
      const account = await LocalUser.loginWithWebCookie(type, 'SOURCEID_TGC=' + tgc);
      const target =
        typeof redirectPath === 'string' && redirectPath.startsWith('/') && !redirectPath.startsWith('//')
          ? (redirectPath as Href)
          : null;
      const stackDepth = navigation.getState()?.routes.length ?? 0;
      if (!current.userid) {
        if (Platform.OS === 'android' || (Platform.OS as string) === 'harmony') {
          BuglyModule.setUserId(account);
        }
        redirect('/(tabs)');
      } else if (target) {
        if (stackDepth >= 2) router.dismiss(1);
        router.replace(target);
      } else if (stackDepth > 2) {
        router.dismiss(2);
      } else {
        redirect('/(tabs)');
      }
    } catch (error: any) {
      const failure = handleError(error);
      if (failure) toast.error('网页登录失败，请稍后重试');
      router.back();
    }
  }, [current.userid, graduate, handleError, navigation, redirect, redirectPath, router]);

  const renderLoading = useCallback(() => {
    return (
      <View className="absolute h-full w-full flex-1 items-center justify-center bg-background">
        <Loading />
      </View>
    );
  }, []);

  return (
    <>
      <Stack.Screen
        options={{
          title: '网页登录',
        }}
      />
      <PageContainer>
        <SafeAreaView edges={['bottom']} className="flex-1">
          <KeyboardAvoidingView behavior="padding" className="flex-1" keyboardVerticalOffset={headerHeight}>
            {ready ? (
              <WebView
                source={{ uri: SSO_LOGIN_URL }}
                onError={() => {
                  setTimeout(() => toast.error('网页加载失败'), 100);
                }}
                onNavigationStateChange={handleNavigationStateChange}
                cacheEnabled={false}
                domStorageEnabled
                thirdPartyCookiesEnabled
                sharedCookiesEnabled={false}
                overScrollMode="never"
                startInLoadingState={true}
                renderLoading={renderLoading}
              />
            ) : (
              renderLoading()
            )}
          </KeyboardAvoidingView>
        </SafeAreaView>
      </PageContainer>
    </>
  );
}
