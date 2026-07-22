/** 数据导出/导入。native:写缓存文件 + 系统分享 / 文档选择器;web:Blob 下载 / fetch 读取。 */
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import type { ExportBundle } from '@/core/models';

export async function exportBundle(bundle: ExportBundle): Promise<void> {
  const json = JSON.stringify(bundle, null, 2);
  const filename = `每日进步-备份-${bundle.exportedAt.slice(0, 10)}.json`;

  if (Platform.OS === 'web') {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return;
  }

  const uri = `${FileSystem.cacheDirectory}${filename}`;
  await FileSystem.writeAsStringAsync(uri, json);
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: '导出每日进步备份' });
  }
}

export type ImportResult =
  | { ok: true; bundle: ExportBundle }
  | { ok: false; reason: 'canceled' | string };

export async function pickAndReadBundle(): Promise<ImportResult> {
  const res = await DocumentPicker.getDocumentAsync({
    type: 'application/json',
    copyToCacheDirectory: true,
  });
  if (res.canceled) return { ok: false, reason: 'canceled' };

  const asset = res.assets[0];
  try {
    const content =
      Platform.OS === 'web'
        ? await fetch(asset.uri).then((r) => r.text())
        : await FileSystem.readAsStringAsync(asset.uri);
    const parsed = JSON.parse(content);
    if (!parsed || !Array.isArray(parsed.entries)) {
      return { ok: false, reason: '文件格式不对,缺少 entries' };
    }
    return { ok: true, bundle: parsed as ExportBundle };
  } catch (e) {
    return { ok: false, reason: (e as Error).message };
  }
}
