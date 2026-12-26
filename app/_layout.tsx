// Install Android text defaults before this layout's component imports.
import '@/utils/patch-text-component';

import Geolocation from '@react-native-community/geolocation';
import { PortalHost } from '@rn-primitives/portal';
import { Stack, type NativeStackHeaderProps } from 'expo-router';
import { getHeaderTitle, Header } from 'expo-router/react-navigation';
import { StatusBar } from 'expo-status-bar';
import { Platform, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { initialWindowMetrics, SafeAreaProvider } from 'react-native-safe-area-context';
import { Toaster } from 'sonner-native';

import { AppThemeProvider } from '@/components/app-theme-provider';
import { DownloadProgress } from '@/components/download-progress';
import { QueryProvider } from '@/components/query-provider';

import { AppConfigProvider } from '@/context/app-config';
import { LearningCenterContextProvider } from '@/context/learning-center';
import { HARMONY_HEADER_RIGHT_CONTAINER_STYLE, StackNavigatorScreenOptions } from '@/lib/constants';

import '../global.css';

const isHarmony = (Platform.OS as string) === 'harmony';

// 关闭 Harmony 定位库自带的“自动申请权限”行为。
if (isHarmony) {
  Geolocation.setRNConfiguration({
    skipPermissionRequests: true,
  });
}

// Harmony Screens loses Animated.event header-height callbacks. Use the same
// measured React Navigation header as the tabs so content offsets stay accurate.
function HarmonyStackHeader({ options, route, back }: NativeStackHeaderProps) {
  return (
    <Header
      {...options}
      title={getHeaderTitle(options, route.name)}
      back={back}
      headerRightContainerStyle={HARMONY_HEADER_RIGHT_CONTAINER_STYLE}
    />
  );
}

// 这个页面作为根页面，我们不会过多放置逻辑，到 app 的逻辑可以查看 (tabs)/_layout.tsx
export default function RootLayout() {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <QueryProvider>
        <AppConfigProvider>
          <AppThemeProvider>
            <KeyboardProvider>
              <GestureHandlerRootView style={styles.root}>
                <LearningCenterContextProvider>
                  <Stack
                    screenOptions={{
                      ...StackNavigatorScreenOptions,
                      ...(isHarmony ? { header: HarmonyStackHeader } : {}),
                    }}
                  >
                    <Stack.Screen name="+not-found" />
                    <Stack.Screen
                      name="toolbox/learning-center/qr-scanner"
                      options={{
                        presentation: 'modal',
                        title: '扫码',
                        // HarmonyOS 直接拉起系统扫码界面，不显示中间页标题栏
                        ...(isHarmony ? { headerShown: false } : {}),
                      }}
                    />
                  </Stack>

                  <Toaster position="top-center" duration={2500} offset={100} style={toastStyle} />
                  <PortalHost />
                  <StatusBar />
                  <DownloadProgress />
                </LearningCenterContextProvider>
              </GestureHandlerRootView>
            </KeyboardProvider>
          </AppThemeProvider>
        </AppConfigProvider>
      </QueryProvider>
    </SafeAreaProvider>
  );
}

const toastStyle = {
  // For better toast background on android
  // Overrides https://github.com/gunnartorfis/sonner-native/blob/9656057710310528e05d98ae22d21520004cf8fa/src/toast.tsx#L504
  ...(Platform.OS === 'android' && { elevation: 20 }),
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
