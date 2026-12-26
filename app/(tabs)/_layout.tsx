import { CourseTabBarIcon, QRCodeTabBarIcon, ToolboxTabBarIcon, UserTabBarIcon } from '@/components/TabBarIcon';
import { BlurView } from 'expo-blur';
import * as QuickActions from 'expo-quick-actions';
import { useQuickActionRouting } from 'expo-quick-actions/router';
import { Stack, Tabs, useNavigation } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { Alert, AppState, Platform, Pressable, StyleSheet, View } from 'react-native';

import { getQuickActionItems, type QuickActionPlatform } from '@/config/quick-actions';

import { getApiV1JwchPing } from '@/api/generate';
import { useTheme } from '@/components/app-theme-provider';
import { useSafeResponseSolve } from '@/hooks/useSafeResponseSolve';
import { HARMONY_HEADER_RIGHT_CONTAINER_STYLE } from '@/lib/constants';
import { checkAndroidUpdate, showAndroidUpdateDialog } from '@/utils/android-update';
import fileCache from '@/utils/file-cache';

const NAVIGATION_TITLE = '首页';

// 进入这个 Layout，我们视为进入 app 主页面，因此会设置一些额外逻辑，比如关于 app 状态的一些信息
export default function TabLayout() {
  useQuickActionRouting();
  const { isDarkTheme } = useTheme();
  const navigation = useNavigation();
  const appState = useRef(AppState.currentState);
  const { handleError } = useSafeResponseSolve();
  useLayoutEffect(() => {
    // 设置标题栏为不可见，但必须设置标题，否则当你进入其他页面时，返回 button 只能显示文件夹
    navigation.setOptions({ title: NAVIGATION_TITLE, headerShown: false });

    // 下面这个 return 语句是用来在组件销毁时恢复标题栏的
    return () => {
      navigation.setOptions({ headerShown: true });
    };
  }, [navigation]);

  // 携带本地 token 去请求服务器，检查 token 活跃状态
  // 这个 token 和用户的 cookie 是两个不同的东西，token 的作用是我们服务端用于验证合法请求的
  // 而 cookie 则是我们用于携带访问教务处的身份信息
  const pingToServre = useCallback(async () => {
    try {
      await getApiV1JwchPing(); // 这里是一个 ping 接口，用来测试服务器是否正常
    } catch (error: any) {
      const data = handleError(error) as { code: string; message: string };
      if (data) {
        Alert.alert('服务器连接失败', data.message);
      }
      // 如果出现异常，例如网络错误或超时，会在 hooks/useSafeResponseSolve.ts 中处理
      // 这里不必做额外的处理
    }
  }, [handleError]);

  // 设置 app 状态监听
  useEffect(() => {
    const subscription = AppState.addEventListener('change', nextAppState => {
      if (appState.current.match(/inactive|background/) && nextAppState === 'active') {
        console.log('App has come to the foreground!');
        pingToServre();
      }
      appState.current = nextAppState;
    });

    return () => {
      subscription.remove();
    };
  });

  useEffect(() => {
    // 安卓检查更新
    if (Platform.OS === 'android') {
      checkAndroidUpdate(handleError, {
        onUpdate: data => {
          showAndroidUpdateDialog(data);
        },
      });
    }
  }, [handleError]);

  // 设置快捷操作（Android，iOS 需要同步配置config，详见 @/app.config.ts ）
  useEffect(() => {
    const platform: QuickActionPlatform = Platform.OS === 'android' || Platform.OS === 'ios' ? Platform.OS : 'harmony';
    QuickActions.setItems(getQuickActionItems(platform));
  }, []);

  // 应用启动时触发一次过期缓存清理
  useEffect(() => {
    fileCache
      .cleanupExpired()
      .then(r => {
        if (r && (r as any).deleted) console.log('Initial cache cleanup deleted', (r as any).deleted, 'files');
      })
      .catch(e => {
        console.log('Initial cache cleanup failed', e);
      });
  }, []);

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <Tabs
        screenOptions={{
          headerTitleAlign: 'center',
          headerShadowVisible: false,
          headerTransparent: true,
          headerRightContainerStyle:
            (Platform.OS as string) === 'harmony' ? HARMONY_HEADER_RIGHT_CONTAINER_STYLE : undefined,
          tabBarAllowFontScaling: false,
          tabBarPosition: 'bottom',
          // eslint-disable-next-line react/no-unstable-nested-components
          tabBarButton: ({ ref: _ref, ...props }) => <Pressable {...(props as any)} android_ripple={null} />,
          tabBarStyle: { position: 'absolute', elevation: 0 },
          // eslint-disable-next-line react/no-unstable-nested-components
          tabBarBackground: () =>
            Platform.OS === 'ios' ? (
              <BlurView
                intensity={50}
                tint="light"
                // eslint-disable-next-line react-native/no-inline-styles
                style={{ ...StyleSheet.absoluteFill, backgroundColor: 'transparent', overflow: 'hidden' }}
              />
            ) : (
              // TODO: 目前是使用了 BlurView 来实现毛玻璃效果，但是这个组件在 Android 上会有问题，因此暂时不使用
              <View className={'flex-1 bg-background/10'} />
            ),
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: '课程',
            // eslint-disable-next-line react/no-unstable-nested-components
            tabBarIcon: ({ focused }) => <CourseTabBarIcon isSelected={focused} isDark={isDarkTheme} />,
          }}
        />
        <Tabs.Screen
          name="toolbox"
          options={{
            title: '工具箱',
            // eslint-disable-next-line react/no-unstable-nested-components
            tabBarIcon: ({ focused }) => <ToolboxTabBarIcon isSelected={focused} isDark={isDarkTheme} />,
          }}
        />
        <Tabs.Screen
          name="qrcode"
          options={{
            title: '一码通',
            // eslint-disable-next-line react/no-unstable-nested-components
            tabBarIcon: ({ focused }) => <QRCodeTabBarIcon isSelected={focused} isDark={isDarkTheme} />,
          }}
        />
        <Tabs.Screen
          name="user"
          options={{
            title: '我的',
            // eslint-disable-next-line react/no-unstable-nested-components
            tabBarIcon: ({ focused }) => <UserTabBarIcon isSelected={focused} isDark={isDarkTheme} />,
          }}
        />
      </Tabs>
    </>
  );
}
