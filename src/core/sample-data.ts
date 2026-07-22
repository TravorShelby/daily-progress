/**
 * 示例数据:用于「成长星图」空状态的一键预览,让用户在还没记录时也能看到
 * 星图长什么样。纯 TS、确定性内容(文本固定),不写入存储 —— 仅供预览/截图。
 *
 * 标签经过精心搭配,能织出一张有疏有密、能体现共现的网。
 */
import { addDays } from './date';
import {
  type CategoryKey,
  type Entry,
  type Magnitude,
  type ProgressPoint,
  newId,
} from './models';
import { scorePoints } from './scoring';

type SamplePoint = {
  text: string;
  category: CategoryKey;
  tags: string[];
  magnitude?: Magnitude;
};

function makeEntry(date: string, points: SamplePoint[]): Entry {
  const progressPoints: ProgressPoint[] = points.map((p) => ({
    id: newId('demo_p'),
    text: p.text,
    category: p.category,
    magnitude: p.magnitude ?? 1,
    tags: p.tags,
  }));
  const createdAt = `${date}T20:30:00.000Z`;
  return {
    id: newId('demo_e'),
    date,
    createdAt,
    updatedAt: createdAt,
    rawText: points.map((p) => p.text).join('。'),
    source: 'freeText',
    progressPoints,
    analysis: {
      summary: '示例的一天',
      encouragement: '这是示例数据,你的记录会织成属于你自己的网。',
      score: scorePoints(progressPoints),
    },
    analyzedBy: 'heuristic',
  };
}

// 活动「配方」:每条对应一种常见的进步,标签经过搭配以产生丰富的共现。
const RECIPES: SamplePoint[][] = [
  [{ text: '读了几十页书', category: 'learning', tags: ['阅读'] }, { text: '背英语单词', category: 'learning', tags: ['英语', '单词'] }],
  [{ text: '早起跑步', category: 'health', tags: ['跑步', '早起'], magnitude: 2 }],
  [{ text: '冥想放松了一会儿', category: 'mindset', tags: ['冥想'] }],
  [{ text: '推进项目并做了复盘', category: 'work', tags: ['项目', '复盘'], magnitude: 2 }],
  [{ text: '写了一篇随笔', category: 'creativity', tags: ['写作'] }],
  [{ text: '健身加拉伸', category: 'health', tags: ['健身', '拉伸'] }],
  [{ text: '刷算法、写练习代码', category: 'learning', tags: ['编程', '算法'] }],
  [{ text: '读原版书练英语', category: 'learning', tags: ['阅读', '英语'], magnitude: 2 }],
  [{ text: '陪家人聊了很久', category: 'relationship', tags: ['陪伴', '沟通'], magnitude: 2 }],
  [{ text: '记账并整理房间', category: 'habit', tags: ['理财', '整理'] }],
  [{ text: '练了半小时吉他', category: 'creativity', tags: ['吉他'] }],
  [{ text: '随手画了张小画', category: 'creativity', tags: ['画画', '写作'] }],
  [{ text: '晚饭后散步、早点睡', category: 'health', tags: ['散步', '睡眠'] }],
  [{ text: '自己做饭、忍住没喝奶茶', category: 'habit', tags: ['做饭', '戒糖'] }],
  [{ text: '整理了学习笔记', category: 'learning', tags: ['笔记', '编程'] }],
  [{ text: '感恩冥想', category: 'mindset', tags: ['冥想', '感恩'] }],
  [{ text: '做了一次汇报演讲', category: 'work', tags: ['演讲', '项目'] }],
  [{ text: '跑步后记得多喝水', category: 'health', tags: ['跑步', '健身', '喝水'] }],
];

// 高频「主线」配方(更常出现 → 星点更大),用于点缀进部分日子。
const POPULAR = [0, 1, 7, 3];

/**
 * 生成约一年的示例记录(从今天往前推一年)。确定性:同样的规则永远得到同样
 * 的数据(不依赖随机/当前时间),便于预览与截图。约 250 天有记录。
 */
export function buildSampleEntries(endDate = '2026-06-30'): Entry[] {
  const start = addDays(endDate, -364);
  const entries: Entry[] = [];
  for (let i = 0; i < 365; i++) {
    if (i % 9 === 4) continue; // 偶尔休息一天,更真实
    const date = addDays(start, i);
    const points: SamplePoint[] = [...RECIPES[(i * 5) % RECIPES.length]];
    // 每隔几天叠加一条主线配方,拉开主题的出现频次(星点大小有层次)
    if (i % 3 === 0) {
      const extra = RECIPES[POPULAR[(i * 2) % POPULAR.length]];
      points.push(...extra);
    }
    entries.push(makeEntry(date, points));
  }
  return entries;
}
