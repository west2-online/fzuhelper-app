import { ResultEnum } from '@/api/enum';
import { postApiV1UserAccountDeletionRequests } from '@/api/generate/zhanghaozhuxiao';
import Loading, { LoadingDialog } from '@/components/loading';
import PageContainer from '@/components/page-container';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { useLogoutAll } from '@/hooks/useLogoutAll';
import { DATETIME_SECOND_FORMAT } from '@/lib/constants';
import { SafeAreaWebView } from '@/modules/safe-area-webview';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { Stack } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

const ACCOUNT_DELETION_NOTICE_URL =
  'https://west2-online.feishu.cn/wiki/JRBywQQnIiPaILkwoPScfCZbnDc?from=from_copylink';

dayjs.extend(utc);

export default function AccountDeletionPage() {
  const logoutAll = useLogoutAll();
  const [webViewKey, setWebViewKey] = useState(0);
  const [isSubmittingDeletion, setIsSubmittingDeletion] = useState(false);
  const deletionInProgress = useRef(false);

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

  const handleConfirm = () => {
    if (deletionInProgress.current) return;

    Alert.alert('确认注销', '提交注销申请后将退出登录。冷静期内重新登录福uu会自动撤销申请。', [
      { text: '取消', style: 'cancel' },
      { text: '提交注销申请', style: 'destructive', onPress: submitAccountDeletion },
    ]);
  };

  return (
    <>
      <Stack.Screen options={{ title: '注销账号' }} />
      <PageContainer>
        <SafeAreaView className="flex-1 bg-background" edges={['left', 'right', 'bottom']}>
          <SafeAreaWebView
            key={webViewKey}
            source={{ uri: ACCOUNT_DELETION_NOTICE_URL }}
            className="flex-1 bg-background"
            allowsBackForwardNavigationGestures
            startInLoadingState
            renderLoading={() => <Loading className="absolute inset-0 bg-background" />}
            renderError={() => (
              <View className="absolute inset-0 items-center justify-center gap-3 bg-background px-6">
                <Text>注销说明加载失败</Text>
                <Button variant="outline" onPress={() => setWebViewKey(key => key + 1)}>
                  <Text>重试</Text>
                </Button>
              </View>
            )}
          />
          <View className="border-t border-border px-4 py-2">
            <Button variant="destructive" onPress={handleConfirm} disabled={isSubmittingDeletion}>
              <Text>确认注销</Text>
            </Button>
          </View>
        </SafeAreaView>
      </PageContainer>
      <LoadingDialog open={isSubmittingDeletion} message="正在提交注销申请…" />
    </>
  );
}
