import { requestPinAppWidget } from '@/modules/native-widget';
import { Stack } from 'expo-router';
import { Platform, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import LabelEntry from '@/components/label-entry';
import PageContainer from '@/components/page-container';
import { Text } from '@/components/ui/text';

import { pushToWebViewNormal } from '@/lib/webview';
import { useCallback } from 'react';
import { toast } from 'sonner-native';

export default function WidgetPage() {
  // REQUEST_NEXT_CLASS = 72201
  // REQUEST_COURSE_TABLE = 72202
  // REQUEST_NEXT_CLASS_LOCK_SCREEN = 72203
  // REQUEST_COURSE_OVERVIEW = 72204

  const showGuide = useCallback(() => {
    pushToWebViewNormal('https://west2-online.feishu.cn/wiki/SitbwKuLriaL5bk7Wbicxdf7nYb');
  }, []);

  const handleAddWidget = useCallback(
    async (requestCode: number) => {
      const result = await requestPinAppWidget(requestCode);
      if (result === 1) {
        toast.success('添加小部件成功，请回到桌面查看');
      } else if (result === 0) {
        toast.error('添加小部件未成功，请重试或通过下方链接查看解决方案');
      } else if (result === 2) {
        // 不支持一键添加，展示手动添加向导
        showGuide();
      } else if (result === 3) {
        // 卓易通
        toast.error('当前设备环境暂不支持小部件功能');
      } else {
        // result=4, 原生鸿蒙拉起添加弹窗后无回调
        // 如果用户确认添加，系统会给提示，无需我们提示
      }
    },
    [showGuide],
  );
  return (
    <>
      <Stack.Screen options={{ title: '桌面小部件' }} />

      <PageContainer>
        <ScrollView className="flex-1 px-8" contentContainerClassName="pt-8">
          <Text className="mb-2 text-sm text-text-secondary">点击你要的小部件，将它添加到桌面</Text>

          <LabelEntry leftText="下节课上什么" onPress={() => handleAddWidget(72201)} />

          {(Platform.OS === 'android' || Platform.OS === 'ios' || (Platform.OS as string) === 'harmony') && (
            <>
              <LabelEntry leftText="今日与明日课程" onPress={() => handleAddWidget(72204)} />
              <Text className="mb-4 text-sm text-text-secondary">
                小号展示当前及剩余课程，中号固定展示今日与明日。长按桌面组件可设置课程备注。
              </Text>
            </>
          )}

          {Platform.OS === 'android' && <LabelEntry leftText="课程表" onPress={() => handleAddWidget(72202)} />}

          {(Platform.OS === 'ios' || (Platform.OS as string) === 'harmony') && (
            <LabelEntry leftText="下一节课锁屏组件" onPress={() => handleAddWidget(72203)} />
          )}
        </ScrollView>
        <SafeAreaView edges={['bottom']}>
          <Text className="mx-auto mb-12 text-primary" onPress={showGuide}>
            添加不成功？点我查看解决方案
          </Text>
        </SafeAreaView>
      </PageContainer>
    </>
  );
}
