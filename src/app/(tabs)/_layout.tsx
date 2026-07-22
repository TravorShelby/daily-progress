import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';

import { Brand } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type IoniconName = keyof typeof Ionicons.glyphMap;

function tabIcon(name: IoniconName) {
  return ({ color, size }: { color: ColorValue; size: number }) => (
    <Ionicons name={name} size={size} color={color} />
  );
}

export default function TabsLayout() {
  const theme = useTheme();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: Brand.primary,
        tabBarInactiveTintColor: theme.muted,
        tabBarStyle: {
          backgroundColor: theme.background,
          borderTopColor: theme.border,
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        sceneStyle: { backgroundColor: theme.background },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: '今天', tabBarIcon: tabIcon('sunny-outline') }}
      />
      <Tabs.Screen
        name="timeline"
        options={{ title: '时间线', tabBarIcon: tabIcon('time-outline') }}
      />
      <Tabs.Screen
        name="review"
        options={{ title: '回顾', tabBarIcon: tabIcon('trending-up-outline') }}
      />
      <Tabs.Screen
        name="graph"
        options={{ title: '星图', tabBarIcon: tabIcon('git-network-outline') }}
      />
      <Tabs.Screen
        name="settings"
        options={{ title: '我的', tabBarIcon: tabIcon('person-outline') }}
      />
    </Tabs>
  );
}
