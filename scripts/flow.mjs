/**
 * 交互流程截图:在 web 上真正输入文字 → 触发分析 → 预览 → 保存,验证完整记录闭环。
 * 前提:`npm run web` 在跑。用法:node scripts/flow.mjs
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
await page.getByPlaceholder('今天我…').waitFor({ timeout: 120_000 });

// 清空 localStorage 并跳过 onboarding,直达今天页
await page.evaluate(() => {
  window.localStorage.clear();
  window.localStorage.setItem('dp:settings', JSON.stringify({ onboarded: true, theme: 'system' }));
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.getByPlaceholder('今天我…').waitFor({ timeout: 60_000 });

await page
  .getByPlaceholder('今天我…')
  .fill('今天终于把拖了两周的报告写完了,中午去跑了步,晚上还读了半小时书,心情也比昨天好');
await page.waitForTimeout(300);
await page.getByText('看见我的进步').click();

// 等预览出现(鼓励语/进步分)
await page.getByText('看见了', { exact: false }).waitFor({ timeout: 30_000 });
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/today-preview.png`, fullPage: true });
console.log('shot today-preview.png');

// 保存
await page.getByText('保存今天').click();
await page.getByText('今天已记录', { exact: false }).waitFor({ timeout: 30_000 });
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/today-saved.png`, fullPage: true });
console.log('shot today-saved.png');

await browser.close();
console.log('done.');
