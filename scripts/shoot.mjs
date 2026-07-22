/**
 * 截图脚本:用 Playwright 在 web 目标上给各路由截图,便于在没有模拟器的情况下做视觉验证。
 * 前提:另开一个进程跑 `npm run web`(默认 http://localhost:8081)。
 * 用法:node scripts/shoot.mjs [route ...]   例:node scripts/shoot.mjs / /timeline
 * 环境变量:SHOOT_BASE 覆盖基地址;SHOOT_THEME=dark 模拟暗色。
 */
import { mkdirSync } from 'node:fs';

import { chromium } from 'playwright';

const BASE = process.env.SHOOT_BASE || 'http://localhost:8081';
const THEME = process.env.SHOOT_THEME === 'dark' ? 'dark' : 'light';
const routes = process.argv.slice(2);
const targets = routes.length ? routes : ['/', '/timeline', '/review', '/settings'];
const OUT = 'docs/shots';

function nameFor(route) {
  const base = route === '/' ? 'today' : route.replace(/^\//, '').replace(/\//g, '_');
  return THEME === 'dark' ? `${base}.dark` : base;
}

mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  colorScheme: THEME,
});
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('  [pageerror]', e.message));

// 首次加载等 Metro 编译完成
console.log(`warming up ${BASE} …`);
try {
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.getByText('进步', { exact: false }).first().waitFor({ timeout: 120_000 });
} catch (e) {
  console.log('  warmup warning:', e.message);
}

for (const route of targets) {
  try {
    await page.goto(BASE + route, { waitUntil: 'networkidle', timeout: 60_000 });
  } catch {
    /* ignore nav timeout, still screenshot */
  }
  await page.waitForTimeout(1200);
  const file = `${OUT}/${nameFor(route)}.png`;
  await page.screenshot({ path: file });
  console.log('shot', file);
}

await browser.close();
console.log('done.');
