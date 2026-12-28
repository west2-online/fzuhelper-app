import AsyncStorage from '@react-native-async-storage/async-storage';
import dayjs from 'dayjs';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as ExpoSplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, Image, Linking, Platform, TouchableOpacity, View } from 'react-native';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Text } from '@/components/ui/text';

import { getApiV1LaunchScreenImagePointTime, getApiV1LaunchScreenScreen } from '@/api/generate';
import SplashImage from '@/assets/images/splash.png';
import SplashLogoIcon from '@/assets/images/splash_logo.png';

import { useRedirectWithoutHistory } from '@/hooks/useRedirectWithoutHistory';
import { configStore } from '@/lib/config-store';
import {
  DATE_FORMAT_DASH,
  SPLASH_DATE,
  SPLASH_DISPLAY_COUNT,
  SPLASH_ID,
  URL_PRIVACY_POLICY,
  URL_USER_AGREEMENT,
} from '@/lib/constants';
import { NotificationManager } from '@/lib/notification';
import { LocalUser } from '@/lib/user';
import { pushToWebViewNormal } from '@/lib/webview';
import BuglyModule from '@/modules/bugly';
import fileCache from '@/utils/file-cache';
import { isAccountExist } from '@/utils/is-account-exist';

ExpoSplashScreen.preventAutoHideAsync();

export default function SplashScreen() {
  const redirect = useRedirectWithoutHistory();

  const { target, cold_launch } = useLocalSearchParams();

  const [shouldShowPrivacyAgree, setShouldShowPrivacyAgree] = useState(true);
  const [privacyDialogVisible, setPrivacyDialogVisible] = useState(false);
  const [isFocus, setIsFocus] = useState(true);
  const splashStarted = useRef(false);

  const [showSplashImage, setShowSplashImage] = useState(false);
  const [splashId, setSplashId] = useState(-1);
  const [splashImage, setSplashImage] = useState('');
  const [splashTarget, setSplashTarget] = useState('');
  const [splashText, setSplashText] = useState('');
  const [splashType, setSplashType] = useState(1);
  const [countdown, setCountdown] = useState(3);
  const [hideSystemBars, setHideSystemBars] = useState(true);
  // const { method } = useLocalSearchParams<{ method: string }>();

  // 合规初始化第三方库
  const initThirdParty = useCallback(async () => {
    console.log('init ThirdParty Libraries');
    await NotificationManager.init();
    if (Platform.OS === 'android' || (Platform.OS as string) === 'harmony') {
      // 崩溃上报
      BuglyModule.initBugly();
    }
  }, []);

  // 跳转DeepLink目标页或主页面
  const navigateToTarget = useCallback(() => {
    setHideSystemBars(false);
    // 延迟使得系统栏恢复显示
    setTimeout(() => {
      if (target && typeof target === 'string') {
        // target如果无效，有not-found兜底，此处无需处理
        // target已被decode, 此处无需重复处理
        console.log('redirect to', target);
        if (cold_launch === 'true') {
          // 冷启动下先进入主页再跳转相应页面，保证返回栈
          redirect('/(tabs)');
          router.push(target);
        } else {
          router.replace(target);
        }
      } else {
        // 无参冷启动
        redirect('/(tabs)');
      }
    }, 1);
  }, [cold_launch, redirect, target]);

  // 获取开屏页，1s 超时
  const fetchSplashWithTimeout = useCallback(async () => {
    const timeout = new Promise<null>((_, reject) => setTimeout(reject, 1000, new Error('timeout')));

    try {
      return await Promise.race([
        getApiV1LaunchScreenScreen({
          type: 1,
          student_id: LocalUser.getUser().userid || '',
          device: Platform.OS,
        }),
        timeout,
      ]);
    } catch (error: any) {
      console.log(error);
      // 超时或无图片均返回 null
      if (error.message === 'timeout' || error?.data?.code === '40001') {
        return null;
      }
      throw error;
    }
  }, []);

  // 拉取Splash并展示
  const getSplash = useCallback(async () => {
    console.log('getSplash');
    try {
      const result = await fetchSplashWithTimeout();

      if (!result || !result.data.data || result.data.data.length === 0) {
        navigateToTarget();
        console.log('no splash to display');
        return;
      }
      const splash = result.data.data[0];
      console.log('splash fetched:', splash);
      if (splash.id?.toString() !== (await AsyncStorage.getItem(SPLASH_ID))) {
        // ID与上次不同，重置计数
        await AsyncStorage.multiSet([
          [SPLASH_DISPLAY_COUNT, '0'],
          [SPLASH_ID, splash.id?.toString() || ''],
        ]);
      }
      const lastDate = await AsyncStorage.getItem(SPLASH_DATE);
      let displayCount = 0;
      // 如果上次展示不是今天，重置计数
      if (lastDate !== dayjs().format(DATE_FORMAT_DASH)) {
        await AsyncStorage.setItem(SPLASH_DISPLAY_COUNT, '0');
      } else {
        displayCount = Number(await AsyncStorage.getItem(SPLASH_DISPLAY_COUNT));
      }
      if ((splash.frequency || 10) < displayCount) {
        navigateToTarget();
        return;
      }
      // 未达到频次，展示
      setSplashId(splash.id || -1);
      setSplashImage(
        (await fileCache.getCachedFile(splash.url as string, {
          maxAge: (splash.end_at || 0) * 1000 - Date.now(),
        })) || '',
      );
      setSplashTarget(splash.href || '');
      setCountdown(splash.duration || 3);
      setSplashText(splash.text || '点击查看详情');
      setSplashType(splash.type || 1);
      setShowSplashImage(true);
      await AsyncStorage.multiSet([
        [SPLASH_DISPLAY_COUNT, (displayCount + 1).toString()],
        [SPLASH_DATE, dayjs().format(DATE_FORMAT_DASH)],
      ]);
    } catch {
      // 不使用 handleError，静默处理
      navigateToTarget();
    }
  }, [fetchSplashWithTimeout, navigateToTarget]);

  // 处理开屏页点击事件
  const handleSplashClick = useCallback(async () => {
    // 网址或URI
    // TODO 类型判断
    if (splashTarget) {
      Linking.openURL(splashTarget).catch(err => Alert.alert('错误', '无法打开链接(' + err + ')'));
    }
    // 计数
    try {
      await getApiV1LaunchScreenImagePointTime({ picture_id: splashId });
    } catch (error: any) {
      console.error(error);
    }
    // 跳过倒计时
    navigateToTarget();
  }, [navigateToTarget, splashId, splashTarget]);

  // 开屏页只检查本地登录状态
  const checkLoginStatus = useCallback(async () => {
    console.log('checkLoginStatus');
    if (splashStarted.current) return;
    splashStarted.current = true;
    const hasAccount = await isAccountExist();
    if (!hasAccount) {
      // 未登录，跳转登录页
      redirect('/(guest)/sso-login');
      return;
    }
    if (LocalUser.needsGraduateLogin) {
      await LocalUser.expireSession();
      redirect({ pathname: '/(guest)/sso-login', params: { graduate: 'true' } });
      return;
    }
    // 到这里我们视为至少登录过 1 次，但可能是非活跃状态，即 cookie 可能不可用
    // 这里的逻辑是，我们默认 cookie 均可用，只需要保障和服务端的通信
    // 当 cookie 不可用时，我们会 delay 到下一次需要 cookie 的请求（例如获取课表）时
    // 此时我们按照正常逻辑请求服务端，会获得 cookie 过期的错误，再由我们客户端静态登录
    // 整个逻辑自动化地实现在了 api/axios.ts 中

    if (Platform.OS === 'android') {
      BuglyModule.setUserId(LocalUser.getUser().userid);
    }

    getSplash(); // 获取开屏页
  }, [getSplash, redirect]);

  // 当用户同意隐私政策时我们触发安装第三方依赖（友盟）和检查登录状态
  const onPrivacyAgree = useCallback(async () => {
    console.log('onPrivacyAgree');
    setShouldShowPrivacyAgree(false);
    initThirdParty();
    checkLoginStatus();
  }, [initThirdParty, checkLoginStatus]);

  const checkAndShowPrivacyAgree = useCallback(async () => {
    console.log('checkAndShowPrivacyAgree');
    await configStore.ready();
    if (configStore.getConfig().privacyAgreed) {
      onPrivacyAgree();
      return;
    }
    setPrivacyDialogVisible(true);
  }, [onPrivacyAgree]);

  useEffect(() => {
    ExpoSplashScreen.hideAsync();
    const handleAppStateChange = (nextAppState: string) => {
      console.log('Splash AppState changed to', nextAppState);
      if (nextAppState === 'active') {
        if (!shouldShowPrivacyAgree) {
          console.log('shouldShowPrivacyAgree false, remove listener');
          subscription.remove();
          return;
        }

        checkAndShowPrivacyAgree();
      }
    };

    // 这个参数是DeepLink带过来的，如果直接桌面启动则为 undefined
    // 下面条件代表桌面冷启动或从DeepLink冷启动，需要手动触发一次，DeepLink热启动会在handleAppStateChange触发
    if (cold_launch !== 'false') {
      checkAndShowPrivacyAgree();
    }

    const subscription = AppState.addEventListener('change', handleAppStateChange);

    return () => {
      subscription.remove();
    };
    // 仅在页面首次挂载执行此方法
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (showSplashImage) {
      const timer = setInterval(() => {
        setCountdown(prev => {
          if (prev === 1) {
            clearInterval(timer);
            navigateToTarget();
          }
          return prev - 1;
        });
      }, 1000);

      return () => clearInterval(timer);
    }
  }, [showSplashImage, navigateToTarget]);

  useFocusEffect(
    useCallback(() => {
      setIsFocus(true);
      return () => {
        setIsFocus(false);
      };
    }, []),
  );

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />

      <View>
        <StatusBar hidden={hideSystemBars} />
        {!showSplashImage ? (
          // 默认开屏
          <Image className="h-full w-full bg-background" source={SplashImage} fadeDuration={0} resizeMode="cover" />
        ) : (
          <View className="flex h-full flex-col">
            {/* Splash内容 */}
            <View className="relative mb-10 flex-1">
              {/* Image 占据全部空间 */}
              <Image className="h-full w-full" src={splashImage} resizeMode="cover" />
              {/* TouchableOpacity 放置在 Image 的下方 */}
              {splashType !== 1 && (
                <View className="absolute bottom-10 left-0 right-0 flex items-center">
                  <TouchableOpacity
                    onPress={handleSplashClick}
                    activeOpacity={0.7}
                    className="h-16 w-1/2 items-center justify-center rounded-full bg-black/60 py-2"
                  >
                    <Text className="text-white">{splashText}</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>

            {/* 底部logo和跳过 */}
            <View className="flex flex-row items-center justify-center pb-11">
              {/* 居中 Image */}
              <View className="flex-1 items-center">
                <Image className="h-10" source={SplashLogoIcon} resizeMode="contain" />
              </View>

              {/* 跳过按钮靠右 */}
              <View className="absolute bottom-11 right-8 w-20 rounded-full border-gray-400 bg-card py-2">
                <TouchableOpacity onPress={navigateToTarget} activeOpacity={0.7}>
                  <Text className="mx-auto">跳过 {countdown}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}
      </View>
      <AlertDialog open={privacyDialogVisible && isFocus}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>欢迎</AlertDialogTitle>
            <AlertDialogDescription>
              <Text>
                感谢您选择使用福uu！我们非常重视对您的个人信息保护，在使用福uu为您提供的服务之前，请您务必审慎阅读、充分理解以下协议：
              </Text>
              {'\n'}
              <Text
                className="text-primary"
                onPress={() => {
                  pushToWebViewNormal(URL_USER_AGREEMENT, '服务协议');
                }}
              >
                《福uu用户服务协议》
              </Text>
              {'\n'}
              <Text
                className="text-primary"
                onPress={() => {
                  pushToWebViewNormal(URL_PRIVACY_POLICY, '隐私政策');
                }}
              >
                《福uu隐私政策》
              </Text>
              {'\n'}
              <Text>如您同意，请点击“同意并继续”，开始您的福uu体验之旅。</Text>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onPress={() => {
                // 退出动作仅适用于安卓
                BackHandler.exitApp();
                if (Platform.OS === 'ios') {
                  setPrivacyDialogVisible(false);
                  Alert.alert(
                    '很遗憾',
                    '我们的隐私政策协议是福uu服务的必要条件，如您不同意，我们将无法为您提供服务。您可以重新打开应用并同意协议。',
                  );
                }
              }}
            >
              <Text>{Platform.OS === 'ios' ? '不同意' : '不同意并退出'}</Text>
            </AlertDialogCancel>
            <AlertDialogAction
              onPress={async () => {
                await configStore.setPrivacyAgreed(true);
                onPrivacyAgree();
              }}
            >
              <Text className="text-white">同意并继续</Text>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
