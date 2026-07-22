/** 截图 onboarding 与 settings。前提:`npm run web` 在跑。 */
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
await page.waitForTimeout(2000);
await page.evaluate(() => window.localStorage.clear());
await page.reload({ waitUntil: 'domcontentloaded' });

// onboarding 第一屏
await page.getByText('每天进步一点点').waitFor({ timeout: 60_000 });
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/onboarding-1.png` });
console.log('shot onboarding-1.png');

await page.getByRole('button', { name: '下一步' }).click();
await page.getByText('写一句话,看见进步').waitFor({ timeout: 10_000 });
await page.getByRole('button', { name: '下一步' }).click();
await page.getByText('数据只属于你').waitFor({ timeout: 10_000 });
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/onboarding-3.png` });
console.log('shot onboarding-3.png');

await page.getByRole('button', { name: '开始记录' }).click();
await page.getByText('看见我的进步').waitFor({ timeout: 10_000 });

// settings
await page.goto(BASE + '/settings', { waitUntil: 'networkidle', timeout: 60_000 }).catch(() => {});
await page.getByText('AI 助手').first().waitFor({ timeout: 30_000 });
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/settings.png`, fullPage: true });
console.log('shot settings.png');

await browser.close();
console.log('done.');
