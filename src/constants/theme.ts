/**
 * App color system (light + dark). Brand = "成长绿" (growth green): small daily
 * progress compounding into something big. Accent amber is used for streaks / 成就.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Brand = {
  primary: '#16A34A',
  primaryDark: '#15803D',
  primaryLight: '#DCFCE7',
  accent: '#F59E0B',
} as const;

export const Colors = {
  light: {
    text: '#0B0F0C',
    textSecondary: '#5B6660',
    background: '#FFFFFF',
    backgroundElement: '#F2F5F3',
    backgroundSelected: '#E4E9E6',
    card: '#FFFFFF',
    border: '#E5E9E6',
    tint: '#16A34A',
    accent: '#D97706',
    success: '#16A34A',
    warning: '#D97706',
    danger: '#DC2626',
    muted: '#9AA5A0',
  },
  dark: {
    text: '#F4F7F5',
    textSecondary: '#A4AFA9',
    background: '#0B0F0C',
    backgroundElement: '#151916',
    backgroundSelected: '#222825',
    card: '#141815',
    border: '#262C28',
    tint: '#34D399',
    accent: '#FBBF24',
    success: '#34D399',
    warning: '#FBBF24',
    danger: '#F87171',
    muted: '#6B7670',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const Radius = {
  sm: 8,
  md: 12,
  lg: 18,
  xl: 28,
  pill: 999,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
