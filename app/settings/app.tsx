import { ResultEnum } from '@/api/enum';
import { postApiV1UserAccountDeletionRequests } from '@/api/generate/zhanghaozhuxiao';
import { CommonSettingsManager } from '@/lib/common-settings';
import AsyncStorage from '@react-native-async-storage/async-storage';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import * as FileSystem from 'expo-file-system/legacy';
import { Link, Stack } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Linking, Platform } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { SafeAreaView } from 'react-native-safe-area-context';
import { toast } from 'sonner-native';

import LabelEntry from '@/components/label-entry';
import { LoadingDialog } from '@/components/loading';
import PageContainer from '@/components/page-container';
import { Text } from '@/components/ui/text';

import LabelSwitch from '@/components/label-switch';
import { useRedirectWithoutHistory } from '@/hooks/useRedirectWithoutHistory';
import { DATETIME_SECOND_FORMAT } from '@/lib/constants';
import { SSOlogoutAndCleanData } from '@/lib/sso';
import { logoutUser } from '@/lib/user';
import { getWebViewHref } from '@/lib/webview';
import { getReleaseChannel, storeReleaseChannel } from '@/utils/android-update';

dayjs.extend(utc);

export default function SettingPage() {
  const redirect = useRedirectWithoutHistory();
  const [releaseChannel, setReleaseChannel] = useState<string | null>('release'); // (仅 Android) 发布渠道
  const [isSubmittingDeletion, setIsSubmittingDeletion] = useState(false);
  const deletionInProgress = useRef(false);

  // 清除数据
  const handleClearData = () => {
    Alert.alert('确认清除', '确认要清除全部数据吗？', [
      {
        text: '取消',
        style: 'cancel',
      },
      {
        text: '清除',
        style: 'destructive',
        onPress: async () => {
          await AsyncStorage.clear(); // 清空 AsyncStorage
          await logoutUser(); // 清除用户数据
          try {
            await FileSystem.deleteAsync(FileSystem.cacheDirectory as string, { idempotent: true }); // 清除系统缓存
          } catch (error) {
            console.error('Error clearing cache directory:', error);
          }
          toast.success('清除完成，请重新登录');
          setTimeout(() => {
            redirect('/(guest)');
          }, 1500);
        },
      },
    ]);
  };
  const logoutAll = async () => {
    try {
      await logoutUser();
      await SSOlogoutAndCleanData();
      redirect('/(guest)');
    } catch (error) {
      console.error('Error clearing storage:', error);
      Alert.alert('清理用户数据失败', '无法清理用户数据');
    }
  };

  const handleLogout = () => {
    Alert.alert('确认退出', '确认要退出登录吗？（含教务系统、统一身份认证等全部登录内容）', [
      {
        text: '取消',
        style: 'cancel',
      },
      {
        text: '退出',
        style: 'destructive',
        onPress: logoutAll,
      },
    ]);
  };

  const submitAccountDeletion = async () => {
    if (deletionInProgress.current) return;
    deletionInProgress.current = true;
    setIsSubmittingDeletion(true);

    try {
      const { data } = await postApiV1UserAccountDeletionRequests();
      if (data?.code !== ResultEnum.SuccessCode) {
        throw new Error('Unexpected account deletion response');
      }

      const cooldownEndsAt = data.data?.cooldown_ends_at;
      const deadline =
        typeof cooldownEndsAt === 'number' && cooldownEndsAt > 0 ? dayjs(cooldownEndsAt).utcOffset(8) : null;
      const deadlineMessage = deadline?.isValid()
        ? `冷静期截止时间为北京时间 ${deadline.format(DATETIME_SECOND_FORMAT)}。`
        : '暂时无法显示冷静期截止时间。';

      Alert.alert(
        '注销申请已提交',
        `${deadlineMessage}\n\n冷静期内重新登录会自动撤销申请。`,
        [
          {
            text: '确定并退出登录',
            onPress: async () => {
              await logoutAll();
              deletionInProgress.current = false;
            },
          },
        ],
        { cancelable: false },
      );
    } catch {
      deletionInProgress.current = false;
      Alert.alert('无法确认注销申请是否提交成功', '请稍后重试。');
    } finally {
      setIsSubmittingDeletion(false);
    }
  };

  const handleAccountDeletion = () => {
    if (deletionInProgress.current) return;

    Alert.alert('注销账号', '申请注销当前福uu账号后，将进入冷静期。冷静期内重新登录福uu会撤销此次申请。', [
      { text: '取消', style: 'cancel' },
      {
        text: '继续',
        onPress: () => {
          Alert.alert('确认注销', '确定提交注销申请吗？申请提交成功后，你将退出登录。', [
            { text: '取消', style: 'cancel' },
            { text: '提交注销申请', style: 'destructive', onPress: submitAccountDeletion },
          ]);
        },
      },
    ]);
  };

  const handleSSOLogout = () => {
    Alert.alert('确认退出', '您确定要退出统一身份认证账户（非教务系统，该账户包含学习中心、一码通等内容）吗？', [
      {
        text: '取消',
        style: 'cancel',
      },
      {
        text: '确定',
        onPress: async () => {
          try {
            await SSOlogoutAndCleanData();
            toast.success('统一身份认证已退出并清除数据');
          } catch (error) {
            console.error('Error clearing storage:', error);
            Alert.alert('清理用户数据失败', '无法清理用户数据');
          }
        },
      },
    ]);
  };

  const handleChangeReleaseChannelIOS = () => {
    Alert.alert(
      '内测计划',
      '苹果内测版 App 由 TestFlight 统一管理，点击确认打开内测指引，如需重新回归正式版可以在 App Store 中重新下载',
      [
        {
          text: '取消',
          style: 'cancel',
        },
        {
          text: '确定',
          onPress: async () => {
            Linking.openURL('https://testflight.apple.com/join/UubMBYAm');
          },
        },
      ],
    );
  };

  const handleChangeReleaseChannelAndroid = () => {
    const newChannel = releaseChannel === 'beta' ? 'release' : 'beta';
    setReleaseChannel(newChannel);
    storeReleaseChannel(newChannel);
  };

  useEffect(() => {
    if (Platform.OS === 'android') {
      getReleaseChannel().then(setReleaseChannel);
    }
  }, []);

  // 添加重置忽略设置的函数
  const handleResetIgnoredAlerts = () => {
    Alert.alert('确认重置', '是否要重置所有已忽略的提示？重置后，所有提示都将再次显示。', [
      {
        text: '取消',
        style: 'cancel',
      },
      {
        text: '重置',
        onPress: async () => {
          await CommonSettingsManager.resetAllIgnoredAlerts();
          toast.success('已重置所有忽略的提示');
        },
      },
    ]);
  };

  return (
    <>
      <Stack.Screen options={{ title: '设置' }} />

      <PageContainer>
        <ScrollView className="flex-1 px-8" contentContainerClassName="pt-8">
          <SafeAreaView edges={['bottom']}>
            {/* 菜单列表 */}
            <Text className="mb-2 text-sm text-text-secondary">基本</Text>

            <Link href="/settings/notifications" asChild>
              <LabelEntry leftText="通知推送" />
            </Link>
            <Link href="/settings/appearance" asChild>
              <LabelEntry leftText="主题换肤" />
            </Link>
            <Link href="/settings/course" asChild>
              <LabelEntry leftText="课程表设置" />
            </Link>
            <LabelEntry leftText="清除数据" onPress={handleClearData} />
            <LabelEntry leftText="退出登录（全部）" onPress={handleLogout} />
            <LabelEntry leftText="退出登录（统一身份认证）" onPress={handleSSOLogout} />
            <LabelEntry leftText="重置忽略的提示" onPress={handleResetIgnoredAlerts} />

            <Text className="mb-2 mt-4 text-sm text-text-secondary">隐私</Text>

            <Link href="/settings/permissions" asChild>
              <LabelEntry leftText="隐私权限设置" />
            </Link>
            <Link href="/settings/personal-info-list" asChild>
              <LabelEntry leftText="个人信息收集清单" />
            </Link>
            <Link
              href={getWebViewHref({ url: 'https://fzuhelper.west2.online/onekey/FZUHelper.html#third-party' })}
              asChild
            >
              <LabelEntry leftText="第三方信息共享清单" />
            </Link>
            <LabelEntry leftText="注销账号" onPress={handleAccountDeletion} disabled={isSubmittingDeletion} />

            {/* <Text className="mb-2 mt-4 text-sm text-text-secondary">Developer</Text> */}
            {/* <LabelEntry leftText="开发者工具" onPress={() => router.push('/devtools')} /> */}

            <Text className="mb-2 mt-4 text-sm text-text-secondary">其他</Text>

            {Platform.OS === 'android' && (
              <LabelSwitch
                label="加入内测计划"
                value={releaseChannel === 'beta'}
                onValueChange={handleChangeReleaseChannelAndroid}
              />
            )}
            {Platform.OS === 'ios' && (
              <LabelEntry leftText="TestFlight 内测计划" onPress={handleChangeReleaseChannelIOS} />
            )}

            <Link href="/common/about" asChild>
              <LabelEntry leftText="关于福uu" />
            </Link>
          </SafeAreaView>
        </ScrollView>
      </PageContainer>
      <LoadingDialog open={isSubmittingDeletion} message="正在提交注销申请…" />
    </>
  );
}
