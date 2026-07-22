/**
 * 离线兜底分析器:纯 TS、确定性。无 API key 时使用,保证 App 完整可用且有正反馈。
 * 设计见 docs/03-ai-design.md。
 */
import type {
  AnalyzeInput,
  AnalyzeResult,
  ChatInput,
  ConnectionInput,
  ConnectionResult,
  GuidedCompileInput,
  GuidedContext,
  ProgressAnalyzer,
  ReviewInput,
  ReviewResult,
  ThemeMergeInput,
  ThemeMergeResult,
} from './analyzer';
import { describeConnection } from './insights';
import {
  CATEGORY_KEYWORDS,
  CATEGORY_SUGGESTIONS,
  ENCOURAGEMENTS,
  GUIDED_QUESTIONS,
  STRONG_SIGNALS,
} from './keywords';
import {
  type CategoryKey,
  CATEGORY_KEYS,
  type DraftProgressPoint,
  type Magnitude,
  categoryOf,
  truncatePointText,
} from './models';
import { reframeTag } from './positive-reframe';
import { scoreBand, scorePoints } from './scoring';
import { pickDeterministic, sampleDeterministic } from './util';

const STOPWORDS = new Set([
  '今天', '然后', '还有', '不过', '但是', '所以', '而且', '另外', '早上', '中午',
  '晚上', '上午', '下午', '其实', '感觉', '觉得', '可能', '应该', '今日', '现在',
]);

const MAX_POINTS = 6;

function splitClauses(text: string): string[] {
  return text
    .split(/[。.!?！?\n\r;；;,，、:：]+/u)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3 && /[\p{L}\p{N}]/u.test(s) && !STOPWORDS.has(s));
}

function classify(clause: string): { category: CategoryKey; matched: string[] } {
  let category: CategoryKey = 'life';
  let bestCount = 0;
  let matched: string[] = [];
  for (const key of Object.keys(CATEGORY_KEYWORDS) as Exclude<CategoryKey, 'life'>[]) {
    const hits = CATEGORY_KEYWORDS[key].filter((kw) => clause.includes(kw));
    if (hits.length > bestCount) {
      bestCount = hits.length;
      category = key;
      matched = hits;
    }
  }
  return { category, matched: matched.slice(0, 2) };
}

function estimateMagnitude(clause: string): Magnitude {
  const strong = STRONG_SIGNALS.filter((w) => clause.includes(w)).length;
  if (strong >= 2 || (strong >= 1 && clause.length >= 18)) return 3;
  if (strong >= 1) return 2;
  return 1;
}

function toPoints(rawText: string): DraftProgressPoint[] {
  const clean = rawText.trim();
  let clauses = splitClauses(clean);
  if (clauses.length === 0 && clean.length > 0) clauses = [clean.slice(0, 60)];
  clauses = clauses.slice(0, MAX_POINTS);

  const points = clauses.map<DraftProgressPoint>((c) => {
    const { category, matched } = classify(c);
    // 只把 tag 归一到正向能力主题(问题词→正向);text/category/magnitude 一律不动。归一后去重。
    const tags = [...new Set(matched.map(reframeTag))];
    return {
      text: truncatePointText(c),
      category,
      magnitude: estimateMagnitude(c),
      tags,
    };
  });

  if (points.length === 0) {
    points.push({
      text: '今天愿意停下来记录一下',
      category: 'mindset',
      magnitude: 1,
      tags: ['记录'],
    });
  }
  return points;
}

function summarize(points: DraftProgressPoint[]): { summary: string; highlight: string } {
  const top = [...points].sort((a, b) => b.magnitude - a.magnitude)[0];
  const summary = points.length === 1 ? top.text : `今天记录了 ${points.length} 个进步`;
  return { summary, highlight: top.text };
}

function monthDay(dateKey: string): string {
  const [, m, d] = dateKey.split('-').map(Number);
  return `${m}月${d}日`;
}

export class HeuristicAnalyzer implements ProgressAnalyzer {
  readonly kind = 'heuristic' as const;

  async analyzeEntry({ rawText, date }: AnalyzeInput): Promise<AnalyzeResult> {
    const points = toPoints(rawText);
    const score = scorePoints(points);
    const band = scoreBand(score);
    const { summary, highlight } = summarize(points);
    return {
      progressPoints: points,
      summary,
      highlight,
      encouragement: pickDeterministic(ENCOURAGEMENTS[band], date + band),
    };
  }

  async generateGuidedQuestions(ctx: GuidedContext): Promise<string[]> {
    return sampleDeterministic(GUIDED_QUESTIONS, 3, ctx.date);
  }

  async compileGuided({ date, answers }: GuidedCompileInput): Promise<AnalyzeResult> {
    const text = answers
      .map((a) => a.answer.trim())
      .filter(Boolean)
      .join('。');
    return this.analyzeEntry({ rawText: text, date });
  }

  async generateReview({ period, rangeLabel, logs }: ReviewInput): Promise<ReviewResult> {
    const periodCN = period === 'week' ? '周' : '月';
    const title = `本${periodCN}回顾`;
    const activeLogs = logs.filter((l) => l.pointCount > 0);
    const activeDays = activeLogs.length;

    if (activeDays === 0) {
      return {
        title,
        narrative: `这${periodCN}还没有记录。没关系,成长从写下第一笔开始——今天就可以。`,
        highlights: [],
        suggestion: pickDeterministic(Object.values(CATEGORY_SUGGESTIONS), rangeLabel),
      };
    }

    const totalPoints = logs.reduce((s, l) => s + l.pointCount, 0);

    // 各类别累计
    const catTotals = Object.fromEntries(CATEGORY_KEYS.map((k) => [k, 0])) as Record<
      CategoryKey,
      number
    >;
    for (const l of logs) {
      for (const k of CATEGORY_KEYS) catTotals[k] += l.categoryCounts[k];
    }
    const topCategory = CATEGORY_KEYS.filter((k) => catTotals[k] > 0).sort(
      (a, b) => catTotals[b] - catTotals[a],
    )[0];

    // 高光:magnitude 最高的几条(去重)
    const allPoints = activeLogs.flatMap((l) => l.entries.flatMap((e) => e.progressPoints));
    const seen = new Set<string>();
    const highlights = [...allPoints]
      .sort((a, b) => b.magnitude - a.magnitude)
      .filter((p) => (seen.has(p.text) ? false : (seen.add(p.text), true)))
      .slice(0, 3)
      .map((p) => p.text);

    const bestDay = [...activeLogs].sort((a, b) => b.score - a.score)[0];

    const narrative =
      `这${periodCN}你记录了 ${activeDays} 天,一共留下 ${totalPoints} 个进步。` +
      (topCategory ? `你最常进步的方向是「${categoryOf(topCategory).label}」。` : '') +
      (bestDay ? `${monthDay(bestDay.date)} 是你状态最好的一天。` : '') +
      `坚持记录的你,正在慢慢看清自己的成长。`;

    // 建议:本期完全空白的类别里挑一个温和提醒;都有则鼓励保持
    const emptyCats = CATEGORY_KEYS.filter((k) => catTotals[k] === 0);
    const suggestion =
      emptyCats.length > 0
        ? CATEGORY_SUGGESTIONS[pickDeterministic(emptyCats, rangeLabel)]
        : `保持这份节奏,下一${periodCN}继续记录就好。`;

    return { title, narrative, highlights, suggestion };
  }

  // 离线兜底:同义词表已在保存时归并过;无模型时不强行猜测语义,返回空建议(宁缺毋滥)。
  async refineThemes(_input: ThemeMergeInput): Promise<ThemeMergeResult> {
    return { merges: [] };
  }

  // 离线兜底:连接解读用确定性文案(基于真实共现证据),保证无 key 也「有话说」、不留白。
  async explainConnection({ themeA, themeB, evidence }: ConnectionInput): Promise<ConnectionResult> {
    return { text: describeConnection(themeA, themeB, evidence) };
  }

  // 本地兜底:没有模型无法真正对话,给一句诚实又温暖的话(并指路开启 AI)。
  async chat({ context }: ChatInput): Promise<string> {
    const streak = context?.streakCurrent ?? 0;
    const streakLine = streak > 0 ? `你已经连续记录 ${streak} 天了,这件事本身就很不容易。` : '';
    return (
      '我现在是本地模式,没法真正展开聊——想要更懂你的对话,可以去「我的」里选一个模型' +
      '(Claude 或 DeepSeek)并填上 key。' +
      streakLine +
      '不过你愿意停下来想想自己的进步,已经很好了。'
    );
  }
}
