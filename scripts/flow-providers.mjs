/**
 * 截图「我的 → AI 助手」的三种供应商状态(Claude / DeepSeek / 自定义),自查多供应商 UI。
 * 前提:dev server 在 8081 跑。用法:node scripts/flow-providers.mjs
 */
import { mkdirSync } from 'node:fs';

import { chromium } from 'playwright';

const BASE = process.env.SHOOT_BASE || 'http://localhost:8081';
const OUT = 'docs/shots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('  [pageerror]', e.message));

await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
await page.waitForTimeout(1500);
// 跳过 onboarding,直达
await page.evaluate(() => {
  window.localStorage.clear();
  window.localStorage.setItem('dp:settings', JSON.stringify({ onboarded: true, theme: 'system' }));
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);

await page.goto(BASE + '/settings', { waitUntil: 'networkidle', timeout: 60_000 }).catch(() => {});
await page.getByText('模型来源').waitFor({ timeout: 30_000 });
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/providers-claude.png`, fullPage: true });
console.log('shot providers-claude.png');

await page.getByText('DeepSeek', { exact: true }).click();
await page.getByText('DeepSeek API Key').waitFor({ timeout: 10_000 });
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/providers-deepseek.png`, fullPage: true });
console.log('shot providers-deepseek.png');

await page.getByText('自定义', { exact: true }).click();
await page.getByText('接口地址 (Base URL)').waitFor({ timeout: 10_000 });
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/providers-custom.png`, fullPage: true });
console.log('shot providers-custom.png');

await browser.close();
console.log('done.');
