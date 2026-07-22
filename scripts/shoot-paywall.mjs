/**
 * 会员付费墙截图:种子数据 → 免费态(四道墙锁 + 升级页)→ 授予 Pro → 解锁态。
 * 前提:`npm run web` 在跑,且 docs/shots/seed.json 已生成。
 * 用法:node scripts/shoot-paywall.mjs
 */
import { mkdirSync, readFileSync } from 'node:fs';

import { chromium } from 'playwright';

const BASE = process.env.SHOOT_BASE || 'http://localhost:8081';
const OUT = 'docs/shots';
mkdirSync(OUT, { recursive: true });

const seed = readFileSync(`${OUT}/seed.json`, 'utf8').trim();

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  colorScheme: 'light',
});
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('  [pageerror]', e.message));

await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
await page.waitForTimeout(2500);

// 种子:记录 + 已引导(免费态,不设 dp:entitlement)
await page.evaluate((entries) => {
  window.localStorage.setItem('dp:entries', entries);
  window.localStorage.setItem('dp:settings', JSON.stringify({ onboarded: true, theme: 'system' }));
  window.localStorage.removeItem('dp:entitlement');
}, seed);
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1800);

async function shoot(route, name) {
  await page.goto(BASE + route, { waitUntil: 'networkidle', timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(1400);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  console.log('shot', name);
}

// 免费态
await shoot('/graph', 'paywall-graph-free');
await shoot('/review', 'paywall-review-free');
await shoot('/settings', 'paywall-settings-free');
await shoot('/paywall', 'paywall-screen');

// 授予 Pro(直接写 entitlement,模拟购买后),再看解锁
await page.evaluate(() => {
  const now = new Date().toISOString();
  const exp = new Date();
  exp.setFullYear(exp.getFullYear() + 1);
  window.localStorage.setItem(
    'dp:entitlement',
    JSON.stringify({ tier: 'pro', source: 'dev', expiresAt: exp.toISOString(), updatedAt: now }),
  );
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1800);

await shoot('/review', 'paywall-review-pro');
await shoot('/settings', 'paywall-settings-pro');

await browser.close();
console.log('done.');
