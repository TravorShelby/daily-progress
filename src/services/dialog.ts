/** 跨平台确认框:native 用 Alert,web 用 window.confirm。 */
import { Alert, Platform } from 'react-native';

export function confirm(
  message: string,
  { title = '确认', confirmLabel = '确定', destructive = false } = {},
): Promise<boolean> {
  if (Platform.OS === 'web') {
    // window 不存在时默认「不确认」,避免破坏性操作在无人确认时执行
    const label = confirmLabel !== '确定' ? `${message}\n\n将执行:${confirmLabel}` : message;
    return Promise.resolve(typeof window !== 'undefined' ? window.confirm(label) : false);
  }
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: '取消', style: 'cancel', onPress: () => resolve(false) },
      {
        text: confirmLabel,
        style: destructive ? 'destructive' : 'default',
        onPress: () => resolve(true),
      },
    ]);
  });
}
