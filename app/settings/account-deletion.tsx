import { ResultEnum } from '@/api/enum';
import { postApiV1UserAccountDeletionRequests } from '@/api/generate';
import Loading, { LoadingDialog } from '@/components/loading';
import PageContainer from '@/components/page-container';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { clearAllLoginData } from '@/hooks/useLogoutAll';
import { useRedirectWithoutHistory } from '@/hooks/useRedirectWithoutHistory';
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
  const redirect = useRedirectWithoutHistory();
  const [webViewKey, setWebViewKey] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [deadlineMessage, setDeadlineMessage] = useState<string | null>(null);
  const deletionStarted = useRef(false);
  const logoutInProgress = useRef(false);

  const logoutAfterDeletion = async (message: string) => {
    if (logoutInProgress.current) return;
    logoutInProgress.current = true;
    setIsProcessing(true);

    try {
      await clearAllLoginData();
    } catch (error) {
      logoutInProgress.current = false;
      setIsProcessing(false);
      console.error('Error clearing storage after account deletion:', error);
      Alert.alert('注销申请已提交', `${message}\n\n退出登录失败，请重试。冷静期内重新登录会自动撤销申请。`, [
        { text: '稍后处理', style: 'cancel' },
        { text: '重试退出登录', onPress: () => logoutAfterDeletion(message) },
      ]);
      return;
    }

    setIsProcessing(false);
    redirect('/(guest)/academic-login');
    Alert.alert('注销申请已提交', `${message}\n\n冷静期内重新登录会自动撤销申请。`, [{ text: '我知道了' }]);
  };

  const submitAccountDeletion = async () => {
    if (deletionStarted.current) return;
    deletionStarted.current = true;
    setIsProcessing(true);

    let data: Awaited<ReturnType<typeof postApiV1UserAccountDeletionRequests>>['data'];
    try {
      ({ data } = await postApiV1UserAccountDeletionRequests());
      if (data?.code !== ResultEnum.SuccessCode) {
        throw new Error('Unexpected account deletion response');
      }
    } catch {
      deletionStarted.current = false;
      setIsProcessing(false);
      Alert.alert('无法确认注销申请是否提交成功', '请稍后重试。');
      return;
    }

    const cooldownEndsAt = data.data?.cooldown_ends_at;
    const deadline =
      typeof cooldownEndsAt === 'number' && cooldownEndsAt > 0 ? dayjs(cooldownEndsAt).utcOffset(8) : null;
    const message = deadline?.isValid()
      ? `冷静期截止时间为北京时间 ${deadline.format(DATETIME_SECOND_FORMAT)}。`
      : '暂时无法显示冷静期截止时间。';

    setDeadlineMessage(message);
    await logoutAfterDeletion(message);
  };

  const handleConfirm = () => {
    if (deletionStarted.current) return;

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
            <Button
              variant={deadlineMessage ? 'default' : 'destructive'}
              onPress={deadlineMessage ? () => logoutAfterDeletion(deadlineMessage) : handleConfirm}
              disabled={isProcessing}
            >
              <Text>{deadlineMessage ? '重试退出登录' : '确认注销'}</Text>
            </Button>
          </View>
        </SafeAreaView>
      </PageContainer>
      <LoadingDialog open={isProcessing} message={deadlineMessage ? '正在退出登录…' : '正在提交注销申请…'} />
    </>
  );
}
