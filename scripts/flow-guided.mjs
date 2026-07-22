/** 引导式流程截图。前提:`npm run web` 在跑。用法:node scripts/flow-guided.mjs */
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
await page.getByText('看见我的进步').waitFor({ timeout: 120_000 });
await page.getByText('让 AI 问问你', { exact: false }).click();

await page.getByPlaceholder('写下来,哪怕一点点…').waitFor({ timeout: 30_000 });
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/guided-q1.png` });
console.log('shot guided-q1.png');

const answers = ['弄懂了一个一直没搞明白的概念', '中午散步晒了太阳', '难过的时候没有钻牛角尖'];
for (let i = 0; i < answers.length; i++) {
  await page.getByPlaceholder('写下来,哪怕一点点…').fill(answers[i]);
  await page.waitForTimeout(200);
  const next = page.getByRole('button', { name: '下一个' });
  if (await next.count()) {
    await next.click();
  } else {
    await page.getByRole('button', { name: '看见我的进步' }).click();
    break;
  }
  await page.waitForTimeout(400);
}

await page.getByText('看见了', { exact: false }).waitFor({ timeout: 30_000 });
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/guided-result.png`, fullPage: true });
console.log('shot guided-result.png');

await browser.close();
console.log('done.');
