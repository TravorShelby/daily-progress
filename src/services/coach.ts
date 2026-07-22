/** 按当前供应商/key 组装教练 Agent 的 ToolModelCaller(照 services/analyzer.ts 的选择逻辑)。 */
import { Platform } from 'react-native';

import type { ToolModelCaller } from '@/core/coach-agent';
import { ClaudeToolCaller } from '@/core/claude-tool-caller';
import type { Settings } from '@/core/models';
import { DEEPSEEK_BASE_URL, resolveDeepseekModel } from '@/core/openai-compatible-analyzer';
import { OpenAICompatibleToolCaller } from '@/core/openai-compatible-tool-caller';

/**
 * apiKey 为「当前供应商」的 key。无 key,或 custom 未填 Base URL/模型 → 返回 null
 * (调用方据此退回无工具的诚实回应)。
 */
export function createCoachCaller(
  apiKey: string | null,
  settings: Settings,
): ToolModelCaller | null {
  const key = apiKey?.trim() || null;
  if (!key) return null;

  const onWeb = Platform.OS === 'web';
  switch (settings.aiProvider) {
    case 'claude':
      return new ClaudeToolCaller({
        apiKey: key,
        model: settings.claudeModel,
        directBrowserAccess: onWeb, // web 直连 Anthropic 需此 header;DeepSeek 无需
      });
    case 'deepseek':
      return new OpenAICompatibleToolCaller({
        apiKey: key,
        baseUrl: DEEPSEEK_BASE_URL,
        model: resolveDeepseekModel(settings.deepseekModel),
      });
    case 'custom': {
      const baseUrl = settings.customBaseUrl.trim();
      const model = settings.customModel.trim();
      if (baseUrl && model) {
        return new OpenAICompatibleToolCaller({ kind: 'custom', apiKey: key, baseUrl, model });
      }
      return null;
    }
  }
  return null;
}
