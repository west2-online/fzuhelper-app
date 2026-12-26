import type { ExpoConfigWithHarmony } from '@expo-harmony/config-plugins';
import quickActionsConfig from './config/quick-actions.json';
import umengConfig from './config/umeng.json';
import { buildNumber, version, versionCode } from './config/version';

const IS_DEV = process.env.APP_VARIANT === 'development';

const androidQuickActionIcons = Object.fromEntries(
  quickActionsConfig.items.map(item => [
    item.platforms.android.icon,
    {
      foregroundImage: item.platforms.android.foregroundImage,
      backgroundColor: item.platforms.android.backgroundColor,
    },
  ]),
);

const config: ExpoConfigWithHarmony = {
  name: 'fzuhelper',
  slug: 'fzuhelper-app',
  version,
  githubUrl: 'https://github.com/west2-online/fzuhelper-app',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: 'fzuhelper',
  platforms: ['ios', 'android', 'harmony'],
  ios: {
    appleTeamId: 'MEWHFZ92DY', // Apple Team ID
    appStoreUrl: 'https://apps.apple.com/us/app/%E7%A6%8Fuu/id866768101',
    bundleIdentifier: IS_DEV ? 'FzuHelper.FzuHelper.dev' : 'FzuHelper.FzuHelper',
    buildNumber,
    bitcode: true,
    supportsTablet: true,
    associatedDomains: ['applinks:fzuhelperapp.west2.online'], // 支持 Apple Universal Link 功能
    icon: {
      // 此处影响的主要是自动变更的桌面图标，参考：https://support.apple.com/zh-cn/guide/iphone/iph385473442/ios
      dark: './assets/images/icon/dark.png',
      light: './assets/images/icon/light.png',
      tinted: './assets/images/icon/tinted.png',
    },
    infoPlist: {
      // infoPlist 配置项，详见：https://developer.apple.com/documentation/bundleresources/information_property_list
      // 或者：https://developer.apple.com/library/archive/documentation/General/Reference/InfoPlistKeyReference/Articles/CocoaKeys.html
      // 出口合规设置，详见：https://developer.apple.com/documentation/Security/complying-with-encryption-export-regulations
      ITSAppUsesNonExemptEncryption: false,
      ITSEncryptionExportComplianceCode: '',
      NSCalendarsFullAccessUsageDescription: '我们需要申请日历权限以导出课表、考场安排等内容到日历',
      NSCalendarsUsageDescription: '我们需要申请日历权限以导出课表、考场安排等内容到日历',
      NSCameraUsageDescription: '我们需要申请相机权限以提供拍照上传头像、学习中心扫码签到等功能',
      NSPhotoLibraryUsageDescription: '我们需要申请相册权限以提供上传头像等功能',
      // 下面这两个定位权限申请缺一不可
      NSLocationWhenInUseUsageDescription: '我们需要在应用内使用您的位置以提供校本化签到定位等功能',
      NSLocationAlwaysAndWhenInUseUsageDescription: '我们需要在应用内使用您的位置以提供校本化签到定位等功能',
      LSApplicationQueriesSchemes: [
        'itms-apps', // 用于跳转到 App Store
        'kysk-fdxy-app', // 模拟「智汇福大」，这个字段需要和给 WebView 传递的 User-Agent 的 appScheme 保持一致，否则依赖 appScheme 做解析的网页会出现问题 — @renbaoshuo, 2026.5.29
      ],
      CFBundleAllowMixedLocalizations: true,
      CFBundleURLName: 'MEWHFZ92DY.FzuHelper.FzuHelper', // URL Scheme，用于跳转到 App，CFBundleURLSchemes Expo 已经帮忙配置好了
      NSAppTransportSecurity: {
        NSAllowsArbitraryLoads: true, // 允许访问非 HTTPS 的内容
      },
      // 关闭 iOS 26 液态玻璃效果
      UIDesignRequiresCompatibility: true,
    },
    entitlements: {
      'com.apple.security.application-groups': ['group.FzuHelper.NextCourse'],
    },
  },
  locales: {
    ja: './locales/japanese.json',
    en: './locales/english.json',
    'zh-Hans': './locales/chinese.json',
    'zh-Hant': './locales/chinese-traditional.json',
  },
  android: {
    package: IS_DEV ? 'com.helper.west2ol.fzuhelper.dev' : 'com.helper.west2ol.fzuhelper',
    versionCode,
    adaptiveIcon: {
      foregroundImage: './assets/images/ic_launcher_foreground.png',
      monochromeImage: './assets/images/ic_launcher_foreground.png',
      backgroundColor: '#FFFFFF',
    },
    permissions: [
      'android.permission.REQUEST_INSTALL_PACKAGES',
      'android.permission.CAMERA',
      'android.permission.READ_CALENDAR',
      'android.permission.WRITE_CALENDAR',
      'android.permission.ACCESS_COARSE_LOCATION',
      'android.permission.ACCESS_FINE_LOCATION',
    ],
  },
  harmony: {
    userInterfaceStyle: 'automatic',
    jsEngine: 'hermes',
    bundleName: 'com.west2online.fzuhelper.next',
    label: '福uu',
    vendor: 'west2-online',
    versionCode,
    icon: './assets/images/icon.png',
    permissions: [
      {
        name: 'ohos.permission.ACCELEROMETER',
      },
      {
        name: 'ohos.permission.INTERNET',
      },
      {
        name: 'ohos.permission.GET_NETWORK_INFO',
      },
      {
        name: 'ohos.permission.APP_TRACKING_CONSENT',
        reason: '用于统计和改进消息推送服务',
        usedScene: {
          abilities: ['EntryAbility'],
          when: 'inuse',
        },
      },
      {
        name: 'ohos.permission.VIBRATE',
      },
      {
        name: 'ohos.permission.CAMERA',
        reason: '用于扫码签到等需要相机的功能',
        usedScene: {
          abilities: ['EntryAbility'],
          when: 'inuse',
        },
      },
      {
        name: 'ohos.permission.LOCATION',
        reason: '用于校本化签到定位',
        usedScene: {
          abilities: ['EntryAbility'],
          when: 'inuse',
        },
      },
      {
        name: 'ohos.permission.APPROXIMATELY_LOCATION',
        reason: '用于校本化签到定位',
        usedScene: {
          abilities: ['EntryAbility'],
          when: 'inuse',
        },
      },
      {
        name: 'ohos.permission.READ_CALENDAR',
        reason: '用于将课表和考场安排导出到系统日历',
        usedScene: {
          abilities: ['EntryAbility'],
          when: 'inuse',
        },
      },
      {
        name: 'ohos.permission.WRITE_CALENDAR',
        reason: '用于将课表和考场安排导出到系统日历',
        usedScene: {
          abilities: ['EntryAbility'],
          when: 'inuse',
        },
      },
    ],
    ...(process.env.EXPO_HARMONY_SIGNING_CONFIG_FILE
      ? { signingConfigFile: process.env.EXPO_HARMONY_SIGNING_CONFIG_FILE }
      : {}),
  },
  plugins: [
    'expo-router',
    [
      'react-native-permissions',
      {
        iosPermissions: ['Camera', 'Calendars', 'Notifications', 'LocationWhenInUse', 'AppTrackingTransparency'],
      },
    ],
    // 放在 expo-build-properties 之前，确保 withDangerousMod 在 PCH 生成 CMakeLists.txt 之后执行并追加 security 目标
    './plugins/with-android-security/plugin-entry.js',
    [
      'expo-build-properties',
      {
        android: {
          buildArchs: ['arm64-v8a'],
          usePrecompiledHeaders: true,
          useLegacyPackaging: true,
          enableMinifyInReleaseBuilds: true,
          enableShrinkResourcesInReleaseBuilds: true,
          extraMavenRepos: ['https://developer.huawei.com/repo/'],
        },
      },
    ],
    './plugins/inject-android-config',
    [
      './plugins/inject-android-network-security-config',
      { networkSecurityConfig: './assets/configs/network_security_config.xml', enable: true },
    ],
    './plugins/with-android-maxSdkVersion.js',
    './plugins/keep-android-resources',
    './plugins/inject-ios-prebuild',
    './modules/safe-area-webview/app.plugin.js',
    [
      './modules/umeng-bridge/app.plugin.js',
      {
        // Umeng values are maintained in one public app configuration file.
        AndroidAppKey: umengConfig.android.appKey,
        channel: umengConfig.channel,
        msgsec: umengConfig.android.messageSecret,
        mipushAppId: umengConfig.android.miPush.appId,
        mipushAppKey: umengConfig.android.miPush.appKey,
        hmspushAppId: umengConfig.android.huaweiPush.appId,
        vivoPushApiKey: umengConfig.android.vivoPush.apiKey,
        vivoPushAppId: umengConfig.android.vivoPush.appId,
        honorPushAppId: umengConfig.android.honorPush.appId,
        oppoPushAppKey: umengConfig.android.oppoPush.appKey,
        oppoPushAppSecret: umengConfig.android.oppoPush.appSecret,
        iOSAppKey: umengConfig.ios.appKey,
        HarmonyAppKey: umengConfig.harmony.appKey,
        HarmonyMessageSecret: umengConfig.harmony.messageSecret,
        bridgingSourcePath: './modules/umeng-bridge/ios/ExpoUmeng-Bridging-Header.h', // (iOS) 源路径（相对于 app.plugin.js 文件）
        bridgingTargetPath: 'fzuhelper/fzuhelper-Bridging-Header.h', // (iOS) 目标路径（相对于 ios 文件夹）这个文件可以不更改
        // 请注意：这个文件的格式是符合{targetName}/{targetName}-Bridging-Header.h的，如果你的targetName不是fzuhelper，请更改
        // 如果需要通用的 Header（即对所有 Target 都生效），你需要将其移动到一个独立的文件夹（比如 ios/Bridging）然后在 Xcode Project
        // 的 config 注入过程中加入`project.addBuildProperty('SWIFT_OBJC_BRIDGING_HEADER', bridgingTargetPath);`
        NSPushNotificationUsageDescription:
          '我们会使用推送通知来推送成绩信息、教务处最新通知，通知发送受福州大学监管，不会泄露您的个人信息',
        NSUserTrackingUsageDescription: '我们会使用设备号来分析软件使用情况，以便提供更好的服务以及修复漏洞',
      },
    ],
    [
      'expo-splash-screen',
      {
        image: './assets/images/ic_launcher_foreground.png',
        // 不设置默认的 backgroundColor，会导致 logo 透明背景被改变
        dark: {
          backgroundColor: '#000000',
        },
        imageWidth: 200,
      },
    ],
    [
      'expo-quick-actions',
      {
        androidIcons: androidQuickActionIcons,
      },
    ],
    './plugins/with-android-theme',
    '@bacons/apple-targets', // Apple Targets (e.g. widget)
    [
      'expo-font',
      {
        android: {
          fonts: [
            {
              fontFamily: 'Roboto',
              fontDefinitions: [
                {
                  path: './assets/fonts/Roboto-Regular.ttf',
                  weight: 400,
                },
                {
                  path: './assets/fonts/Roboto-Bold.ttf',
                  weight: 700,
                },
              ],
            },
          ],
        },
      },
    ],
    '@expo-harmony/expo-constants',
    [
      '@expo-harmony/expo-font',
      {
        fonts: [
          { fontFamily: 'Roboto', fontDefinitions: [{ path: './assets/fonts/Roboto-Regular.ttf' }] },
          './assets/fonts/Roboto-Regular.ttf',
          './assets/fonts/Roboto-Bold.ttf',
          './node_modules/@react-native-vector-icons/ionicons/fonts/Ionicons.ttf',
        ],
      },
    ],
    [
      '@expo-harmony/expo-splash-screen',
      {
        image: './assets/images/ic_launcher_foreground.png',
        backgroundColor: '#FFFFFF',
        dark: { backgroundColor: '#000000' },
        resizeMode: 'contain',
      },
    ],
    '@expo-harmony/expo-system-ui',
    '@expo-harmony/expo-navigation-bar',
    '@expo-harmony/expo-sharing',
    [
      '@expo-harmony/expo-build-properties',
      {
        harmony: {
          targetSdkVersion: 24,
          compatibleSdkVersion: 23,
          ...(process.env.CI === 'true' ? { abiFilters: ['arm64-v8a'] } : {}),
        },
      },
    ],
    require.resolve('./plugins/with-harmony.js'),
    require.resolve('./modules/fzuhelper-quick-actions/app.plugin.js'),
    // Base mods must be registered last.
    '@expo-harmony/prebuild-config',
  ],
  experiments: {
    outOfTreePlatforms: true,
    typedRoutes: true,
  },
  extra: {
    eas: {
      projectId: '7f521ea8-db0e-4bf3-a6ce-ff469936e540',
    },
  },
};

export default config;
