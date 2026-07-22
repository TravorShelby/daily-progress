/**
 * 各 AI 供应商 API key 的安全存取(按供应商分槽,互不覆盖)。
 * native 用 expo-secure-store(系统钥匙串/Keystore);web 没有 SecureStore,
 * 退回 AsyncStorage(本地优先、个人使用可接受)。
 * SecureStore 仅允许键名字符 [A-Za-z0-9._-],故用点号分隔。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { AiProvider } from '@/core/models';

const isWeb = Platform.OS === 'web';
const LEGACY_CLAUDE_KEY = 'dp.claudeApiKey'; // 老版本只存过 Claude key 的旧键名
const slot = (p: AiProvider) => `dp.apiKey.${p}`;

async function rawGet(name: string): Promise<string | null> {
  try {
    return isWeb ? await AsyncStorage.getItem(name) : await SecureStore.getItemAsync(name);
  } catch {
    return null;
  }
}

async function rawSet(name: string, value: string): Promise<void> {
  if (isWeb) await AsyncStorage.setItem(name, value);
  else await SecureStore.setItemAsync(name, value);
}

async function rawRemove(name: string): Promise<void> {
  try {
    if (isWeb) await AsyncStorage.removeItem(name);
    else await SecureStore.deleteItemAsync(name);
  } catch {
    /* 忽略:删除失败不影响主流程 */
  }
}

export async function getApiKey(provider: AiProvider): Promise<string | null> {
  const k = await rawGet(slot(provider));
  if (k) return k;
  // 迁移:老用户的 Claude key 存在旧键名下,读时兜底
  if (provider === 'claude') return rawGet(LEGACY_CLAUDE_KEY);
  return null;
}

export async function setApiKey(provider: AiProvider, key: string | null): Promise<void> {
  const trimmed = key?.trim() || null;
  if (trimmed) await rawSet(slot(provider), trimmed);
  else await rawRemove(slot(provider));
  // 写过新槽后清理旧键名,避免迁移残留
  if (provider === 'claude') await rawRemove(LEGACY_CLAUDE_KEY);
}
