/**
 * 教练 `queryRecords` 工具的**结构化查询**(纯 core、确定性):按 period 真正切时间范围、
 * 按 theme 用同义词表归一匹配,返回给模型的短摘要。CLI 与 App 的执行器共用这一份。
 *
 * 铁律落点:查询=事实=代码管(不走 AI、不走 RAG);「今天」由调用方注入,保确定性可单测。
 */
import { startOfMonth, startOfWeek } from './date';
import type { Entry, ProgressPoint } from './models';
import { canonicalizeTag, normalizeTag } from './themes';

export type QueryPeriod = 'today' | 'week' | 'month';
export type QueryArgs = { period?: QueryPeriod; theme?: string };

/** period → 时间范围下界(日键);不限时返回 null。 */
function rangeStart(period: QueryPeriod | undefined, today: string): string | null {
  if (period === 'today') return today;
  if (period === 'week') return startOfWeek(today);
  if (period === 'month') return startOfMonth(today);
  return null;
}

function periodLabel(period?: QueryPeriod): string {
  return period === 'today'
    ? '今天'
    : period === 'week'
      ? '本周'
      : period === 'month'
        ? '本月'
        : '目前';
}

/** 一个进步点是否命中主题:tag 归一后同名,或原文/标签包含该词。 */
function matchTheme(p: ProgressPoint, theme: string): boolean {
  const key = canonicalizeTag(theme);
  if (!key) return true;
  if (typeof p.text === 'string' && p.text.includes(theme)) return true;
  const tags = Array.isArray(p.tags) ? p.tags : [];
  return tags.some((t) => {
    const n = normalizeTag(t);
    return !!n && (canonicalizeTag(n) === key || n.includes(theme));
  });
}

/**
 * 结构化查询用户进步,返回**短摘要**(回喂模型,省 token)。
 * @param today 注入的今天(日键 YYYY-MM-DD),用于确定性算时间范围。
 */
export function queryProgressSummary(entries: Entry[], args: QueryArgs, today: string): string {
  const start = rangeStart(args.period, today);
  const theme = (args.theme ?? '').trim();

  const inRange = (Array.isArray(entries) ? entries : []).filter((e) => {
    const d = typeof e?.date === 'string' ? e.date : '';
    if (!d || d > today) return false; // 排除空日期与未来
    return start ? d >= start : true;
  });

  let points = inRange.flatMap((e) => (Array.isArray(e?.progressPoints) ? e.progressPoints : []));
  points = points.filter(Boolean);
  if (theme) points = points.filter((p) => matchTheme(p, theme));

  const scope = theme ? `${periodLabel(args.period)}关于「${theme}」` : periodLabel(args.period);
  if (points.length === 0) return `${scope}还没有相关记录`;
  const sample = points.slice(0, 6).map((p) => p.text).join('、');
  return `${scope}共 ${points.length} 条进步:${sample}`;
}
