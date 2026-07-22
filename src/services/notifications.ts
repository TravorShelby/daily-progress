/** 每日本地提醒。web 不支持本地定时通知 → 全部 no-op。 */
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

const isWeb = Platform.OS === 'web';

const MESSAGES = [
  '今天有什么小小的进步?花 30 秒记一笔吧。',
  '别让今天悄悄溜走 —— 看看自己进步了什么。',
  '记录一下今天,哪怕只是「我撑过来了」。',
  '一句话就好,记下今天的一点点进步。',
];

const CHANNEL_ID = 'daily-reminder';

/** 应用启动时配置前台展示 + Android 通知 channel(否则提醒可能低优先级/无声)。 */
export function configureNotifications(): void {
  if (isWeb) return;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === 'android') {
    Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: '每日提醒',
      importance: Notifications.AndroidImportance.HIGH,
    }).catch(() => {});
  }
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (isWeb) return false;
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const req = await Notifications.requestPermissionsAsync();
  return req.granted;
}

export async function scheduleDailyReminder(hour: number, minute: number): Promise<void> {
  if (isWeb) return;
  await Notifications.cancelAllScheduledNotificationsAsync();
  await Notifications.scheduleNotificationAsync({
    content: {
      title: '每日进步',
      body: MESSAGES[Math.floor(Math.random() * MESSAGES.length)],
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour,
      minute,
      channelId: CHANNEL_ID,
    },
  });
}

export async function cancelReminders(): Promise<void> {
  if (isWeb) return;
  await Notifications.cancelAllScheduledNotificationsAsync();
}

/** 根据提醒设置应用调度:开启则(申请权限并)调度,关闭则取消。返回最终是否已开启。 */
export async function applyReminder(reminder: {
  enabled: boolean;
  hour: number;
  minute: number;
}): Promise<boolean> {
  if (isWeb) return false;
  try {
    if (!reminder.enabled) {
      await cancelReminders();
      return false;
    }
    const granted = await ensureNotificationPermission();
    if (!granted) return false;
    await scheduleDailyReminder(reminder.hour, reminder.minute);
    return true;
  } catch {
    // 通知相关原生调用绝不冒泡(权限受限/Expo Go 限制等)
    return false;
  }
}
