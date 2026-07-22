/** 按当前供应商/key/模型组装 AnalyzerService(选定的 AI 作主 + Heuristic 兜底)。 */
import { Platform } from 'react-native';

import { AnalyzerService } from '@/core/analyzer-service';
import { ClaudeAnalyzer } from '@/core/claude-analyzer';
import { HeuristicAnalyzer } from '@/core/heuristic-analyzer';
import type { ProgressAnalyzer } from '@/core/analyzer';
import type { Settings } from '@/core/models';
import {
  DEEPSEEK_BASE_URL,
  OpenAICompatibleAnalyzer,
  resolveDeepseekModel,
} from '@/core/openai-compatible-analyzer';

/**
 * apiKey 为「当前供应商」的 key(由 app-context 按 settings.aiProvider 取出)。
 * 无 key,或 custom 未填 Base URL/模型 → 主分析器为 null,只用本地兜底。
 */
export function createAnalyzerService(apiKey: string | null, settings: Settings): AnalyzerService {
  const heuristic = new HeuristicAnalyzer();
  const key = apiKey?.trim() || null;
  if (!key) return new AnalyzerService(null, heuristic);

  const onWeb = Platform.OS === 'web';
  let primary: ProgressAnalyzer | null = null;

  switch (settings.aiProvider) {
    case 'claude':
      primary = new ClaudeAnalyzer({
        apiKey: key,
        model: settings.claudeModel,
        // web(react-native-web)在浏览器里直连 Anthropic 需要此 header
        directBrowserAccess: onWeb,
      });
      break;
    case 'deepseek':
      primary = new OpenAICompatibleAnalyzer({
        kind: 'deepseek',
        apiKey: key,
        baseUrl: DEEPSEEK_BASE_URL,
        model: resolveDeepseekModel(settings.deepseekModel),
      });
      break;
    case 'custom': {
      const baseUrl = settings.customBaseUrl.trim();
      const model = settings.customModel.trim();
      if (baseUrl && model) {
        primary = new OpenAICompatibleAnalyzer({ kind: 'custom', apiKey: key, baseUrl, model });
      }
      break;
    }
  }

  return new AnalyzerService(primary, heuristic);
}
