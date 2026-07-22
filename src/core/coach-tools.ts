/**
 * 进步教练 Agent 的工具集(B1:只两个)。纯数据 schema,零副作用、零 RN/Expo 依赖。
 *
 * write=true 的工具走「AI 决定」——模型决定调用即由引擎直接执行,**不弹用户确认**;
 * UI 可据 write 标记做「已记录 · 撤销」的事后兜底。真正的存/查由注入的 ToolExecutor 负责,
 * 本文件只定义「给模型看的中文说明 + 参数 JSON Schema」。设计见 docs/coach-agent-b1-spec.md。
 */
export type CoachToolName = 'saveProgress' | 'queryRecords' | 'renameTheme' | 'mergeThemes';

export type CoachToolSpec = {
  name: CoachToolName;
  description: string; // 给模型的说明(决定何时调用)
  parameters: Record<string, unknown>; // JSON Schema(供 Claude tool input_schema)
  write: boolean; // true=写操作(AI 决定后直接执行,UI 可提供撤销)
};

export const COACH_TOOLS: CoachToolSpec[] = [
  {
    name: 'saveProgress',
    description:
      '把用户此刻说的一段进步/经历记进他【今天】的成长记录。当用户描述了今天做的事、或明确想记一笔时调用。' +
      '只传原话或忠实凝练,不要美化、不要编造。归属日期由系统自动填今天,你不要提供日期。',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '要记录的文字(用户原话或忠实凝练)' },
      },
      required: ['text'],
    },
    write: true,
  },
  {
    name: 'queryRecords',
    description:
      '查用户已有的进步记录,用来回答「我最近/这个月在某方面有哪些进步」这类问题,或在鼓励前先看看事实。',
    parameters: {
      type: 'object',
      properties: {
        period: {
          type: 'string',
          enum: ['today', 'week', 'month'],
          description: '时间范围,默认不限',
        },
        theme: { type: 'string', description: '可选,某个方向/主题,如「跑步」「自律」' },
      },
    },
    write: false,
  },
  {
    name: 'renameTheme',
    description:
      '给用户成长地图里的一个主题/方向改名(仅当用户明确要求改名时)。' +
      '只改这个主题的显示名,不影响任何记录。若新名字已是另一个主题,请改用 mergeThemes。',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: '要改名的主题现在的名字,如「跑步」' },
        to: { type: 'string', description: '新名字,如「晨跑」' },
      },
      required: ['from', 'to'],
    },
    write: true,
  },
  {
    name: 'mergeThemes',
    description:
      '把两个重复/同义的主题合并成一个(仅当用户明确要求合并时)。' +
      'from 会并入 into,from 的所有记录归到 into 名下;不影响任何记录本身。',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: '被并入(消失)的主题名,如「看书」' },
        into: { type: 'string', description: '保留的目标主题名,如「读书」' },
      },
      required: ['from', 'into'],
    },
    write: true,
  },
];
