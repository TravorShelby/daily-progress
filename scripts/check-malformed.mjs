/** 验证:畸形数据进入存储后,各聚合屏不再白屏崩溃(HIGH 修复回归测试)。 */
import { chromium } from 'playwright';

const BASE = process.env.SHOOT_BASE || 'http://localhost:8081';

const MALFORMED = JSON.stringify([
  { id: 'good', date: '2026-06-29', createdAt: '2026-06-29T10:00:00.000Z', updatedAt: '2026-06-29T10:00:00.000Z', rawText: '正常', source: 'freeText', analyzedBy: 'heuristic', analysis: { summary: 's', encouragement: 'e', score: 50 }, progressPoints: [{ id: 'p1', text: '读书', category: 'learning', magnitude: 2, tags: [] }] },
  { id: 'no-points', date: '2026-06-30' }, // 缺 progressPoints / analysis
  { id: 'bad-points', date: '2026-06-28', progressPoints: 'oops' }, // points 非数组
  { id: 'bad-cat', date: '2026-06-27', progressPoints: [{ text: 'x', category: 'NOPE', magnitude: 9 }] },
  'not-an-object',
  null,
]);

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
let pageErrors = 0;
page.on('pageerror', (e) => {
  pageErrors++;
  console.log('  [pageerror]', e.message);
});

await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
await page.waitForTimeout(2500);
await page.evaluate((entries) => {
  window.localStorage.setItem('dp:entries', entries);
  window.localStorage.setItem('dp:settings', JSON.stringify({ onboarded: true, theme: 'system' }));
}, MALFORMED);
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);

let ok = true;
for (const [route, marker] of [['/', '今天'], ['/timeline', '时间线'], ['/review', '回顾'], ['/day/2026-06-29', '6月29日']]) {
  await page.goto(BASE + route, { waitUntil: 'networkidle', timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(900);
  const visible = await page.getByText(marker, { exact: false }).first().isVisible().catch(() => false);
  console.log(`${route} → ${visible ? 'OK 渲染' : 'FAIL 未渲染'} (${marker})`);
  if (!visible) ok = false;
}

await browser.close();
console.log(ok && pageErrors === 0 ? '\n✅ 畸形数据未导致崩溃' : `\n❌ 有问题 (errors=${pageErrors})`);
process.exit(ok && pageErrors === 0 ? 0 : 1);
