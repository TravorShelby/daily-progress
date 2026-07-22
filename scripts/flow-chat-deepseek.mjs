/**
 * 自查:web 上选了 DeepSeek 并填了 key,聊天应显示「跨域 banner + 真实错误」,而非误导的"本地模式"。
 * 前提:dev server 在 8081 跑。用法:node scripts/flow-chat-deepseek.mjs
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
  window.localStorage.setItem(
    'dp:settings',
    JSON.stringify({ onboarded: true, theme: 'system', aiProvider: 'deepseek', deepseekModel: 'deepseek-v4-flash' }),
  );
  window.localStorage.setItem('dp.apiKey.deepseek', 'sk-fake-key-for-ui-test');
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.getByPlaceholder('今天我…').waitFor({ timeout: 60_000 });

await page.getByText('和 AI 教练聊聊').click();
await page.getByText('进步教练', { exact: true }).waitFor({ timeout: 15_000 });
await page.waitForTimeout(400);

await page.getByPlaceholder('跟教练说点什么…').fill('帮我想想怎么坚持早起');
await page.getByLabel('发送').click();
await page.getByText('没接上', { exact: false }).waitFor({ timeout: 20_000 });
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/chat-deepseek-error.png` });
console.log('shot chat-deepseek-error.png');

await browser.close();
console.log('done.');
