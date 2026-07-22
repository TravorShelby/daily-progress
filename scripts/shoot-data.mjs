/**
 * 注入种子数据后截图(浅色/暗色)。前提:`npm run web` 在跑,且已生成 docs/shots/seed.json。
 * 用法:node scripts/shoot-data.mjs          # 浅色
 *      SHOOT_THEME=dark node scripts/shoot-data.mjs   # 暗色
 */
import { mkdirSync, readFileSync } from 'node:fs';

import { chromium } from 'playwright';

const BASE = process.env.SHOOT_BASE || 'http://localhost:8081';
const THEME = process.env.SHOOT_THEME === 'dark' ? 'dark' : 'light';
const OUT = 'docs/shots';
mkdirSync(OUT, { recursive: true });

const seed = readFileSync(`${OUT}/seed.json`, 'utf8').trim();

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  colorScheme: THEME,
});
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('  [pageerror]', e.message));

await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
await page.waitForTimeout(2500);

await page.evaluate(
  ([entries, theme]) => {
    window.localStorage.setItem('dp:entries', entries);
    window.localStorage.setItem('dp:settings', JSON.stringify({ onboarded: true, theme }));
  },
  [seed, THEME === 'dark' ? 'dark' : 'system'],
);
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1800);

const suffix = THEME === 'dark' ? '.dark' : '';
async function shoot(route, name) {
  await page.goto(BASE + route, { waitUntil: 'networkidle', timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/${name}${suffix}.png`, fullPage: true });
  console.log('shot', `${name}${suffix}`);
}

await shoot('/', 'today-data');
await shoot('/timeline', 'timeline-data');
await shoot('/review', 'review-data');
await shoot('/settings', 'settings-data');

await browser.close();
console.log('done.');
