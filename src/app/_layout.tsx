import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useColorScheme as useSystemScheme, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { Onboarding } from '@/components/onboarding';
import { Colors } from '@/constants/theme';
import { applyReminder, configureNotifications } from '@/services/notifications';
import { AppProvider, useApp } from '@/store/app-context';
import { ThemeModeProvider } from '@/store/theme-context';

SplashScreen.preventAutoHideAsync().catch(() => {});

function ThemedApp() {
  const { settings, ready } = useApp();
  const system = useSystemScheme();
  const scheme =
    settings.theme === 'system' ? (system === 'dark' ? 'dark' : 'light') : settings.theme;

  useEffect(() => {
    configureNotifications();
  }, []);

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  // 启动/设置变更/导入后,让系统调度与提醒设置保持一致(关闭时 applyReminder 内部会取消)
  useEffect(() => {
    if (ready) void applyReminder(settings.reminder);
  }, [ready, settings.reminder.enabled, settings.reminder.hour, settings.reminder.minute]);

  return (
    <ThemeModeProvider scheme={scheme}>
      <ThemeProvider value={scheme === 'dark' ? DarkTheme : DefaultTheme}>
        {!ready ? (
          // 数据加载完成前不渲染屏幕,避免老用户冷启动闪现「还没有记录」空态
          <View style={{ flex: 1, backgroundColor: Colors[scheme].background }} />
        ) : (
          <>
            <Stack screenOptions={{ headerShown: false }}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="guided" options={{ presentation: 'modal' }} />
              <Stack.Screen name="paywall" options={{ presentation: 'modal' }} />
              {/* 全屏卡片(非 modal):聊天页底部输入框 + 键盘规避在 iOS 上更可靠 */}
              <Stack.Screen name="chat" />

            </Stack>
            {!settings.onboarded ? <Onboarding /> : null}
          </>
        )}
        <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      </ThemeProvider>
    </ThemeModeProvider>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AppProvider>
        <ThemedApp />
      </AppProvider>
    </GestureHandlerRootView>
  );
}
