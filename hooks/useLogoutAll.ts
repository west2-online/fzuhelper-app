import { useRedirectWithoutHistory } from '@/hooks/useRedirectWithoutHistory';
import { SSOlogoutAndCleanData } from '@/lib/sso';
import { logoutUser } from '@/lib/user';
import { Alert } from 'react-native';

export async function clearAllLoginData() {
  await logoutUser();
  await SSOlogoutAndCleanData();
}

export function useLogoutAll() {
  const redirect = useRedirectWithoutHistory();

  return async () => {
    try {
      await clearAllLoginData();
      redirect('/(guest)');
    } catch (error) {
      console.error('Error clearing storage:', error);
      Alert.alert('清理用户数据失败', '无法清理用户数据');
    }
  };
}
