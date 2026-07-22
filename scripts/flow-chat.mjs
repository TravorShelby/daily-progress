/**
 * 截图「今天页教练入口」+「进步教练对话页」(含本地兜底回复),自查 chat UI。
 * 前提:dev server 在 8081 跑。用法:node scripts/flow-chat.mjs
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
await page.evaluate(() => {
  window.localStorage.clear();
  window.localStorage.setItem('dp:settings', JSON.stringify({ onboarded: true, theme: 'system' }));
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.getByPlaceholder('今天我…').waitFor({ timeout: 60_000 });
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/today-with-chat-entry.png`, fullPage: true });
console.log('shot today-with-chat-entry.png');

// 进入对话页
await page.getByText('和 AI 教练聊聊').click();
await page.getByText('进步教练', { exact: true }).waitFor({ timeout: 15_000 });
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/chat-empty.png` });
console.log('shot chat-empty.png');

// 发一句话,看本地兜底回复
await page.getByPlaceholder('跟教练说点什么…').fill('今天有点累,但还是写了进步记录');
await page.getByLabel('发送').click();
await page.getByText('没法真正展开聊', { exact: false }).waitFor({ timeout: 15_000 });
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/chat-reply.png` });
console.log('shot chat-reply.png');

await browser.close();
console.log('done.');
