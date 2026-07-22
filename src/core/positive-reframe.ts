/**
 * 负面词 → 正向能力主题 的**小映射**(确定性、纯数据、无副作用)。
 *
 * 为什么存在:成长 Wiki 的主题节点应是「正向成长方向」,不该冒出「拖延/焦虑」这类**问题词节点**
 * (用户点进「拖延」词条看到「你在拖延上坚持了 3 天」很荒诞)。所以无论是 AI 把「克服拖延」
 * 提炼成 tag,还是 heuristic 从负面情绪关键词命中 tag,都在此**归一到正向能力主题**。
 *
 * 铁律(呼应 docs/03-ai-design.md「总纲」):
 *  - **只改 tag**(喂给主题层的词),**绝不改** rawText / 进步点 text —— 原文如实保留。
 *  - **只收「问题词 → 明确的正向能力」这一小撮**,不做泛化 NLP 规则;拿不准就不收(宁缺毋滥)。
 *  - 正向能力名与 theme-aliases.ts 的规范名对齐,归一后能顺畅进入既有主题。
 */

/** 正向能力主题名 → 归入它的问题词/负面词。刻意保持小;新增前先确认对应关系明确无歧义。 */
export const REFRAME_TO_POSITIVE: Record<string, string[]> = {
  自律: ['拖延'],
  情绪: ['焦虑', '难过', '压力', '内耗'],
};

/** 问题词 → 正向能力名 的反查表(模块加载时一次性构建)。同词多映时取先出现者。 */
const NEG_TO_POS: ReadonlyMap<string, string> = (() => {
  const m = new Map<string, string>();
  for (const [positive, negatives] of Object.entries(REFRAME_TO_POSITIVE)) {
    for (const n of negatives) {
      const t = n.trim();
      if (t && !m.has(t)) m.set(t, positive);
    }
  }
  return m;
})();

/**
 * 若 tag 是已知问题词,返回其正向能力主题名;否则**原样返回**。
 * 纯查表、确定性、无副作用。不认识的词一律不动(不做泛化)。
 */
export function reframeTag(tag: string): string {
  return NEG_TO_POS.get(tag.trim()) ?? tag;
}
