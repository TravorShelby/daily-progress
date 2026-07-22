/**
 * 生成 App 图标/启动图:用 Chromium 把 SVG 栅格化成 PNG(无需设计工具)。
 * 概念:绿色渐变背景 + 白色「逐日升高的三根柱子 + 一点星光」= 每天累积的微小进步。
 * 用法:node scripts/gen-icons.mjs
 */
import { mkdirSync } from 'node:fs';

import { chromium } from 'playwright';

const DIR = 'assets/images';
mkdirSync(DIR, { recursive: true });

const MARK = `
  <g fill="#ffffff">
    <rect x="307" y="600" width="110" height="120" rx="26"/>
    <rect x="457" y="500" width="110" height="220" rx="26"/>
    <rect x="607" y="380" width="110" height="340" rx="26"/>
    <path d="M662 250 L680 296 L726 300 L680 304 L662 350 L644 304 L598 300 L644 296 Z"/>
  </g>`;

function fullSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
    <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#22C55E"/><stop offset="1" stop-color="#15803D"/>
    </linearGradient></defs>
    <rect width="1024" height="1024" rx="230" fill="url(#g)"/>
    ${MARK}
  </svg>`;
}

function markSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
    <g transform="translate(0,-30)">${MARK}</g>
  </svg>`;
}

const browser = await chromium.launch();

async function render(svg, size, file, transparent) {
  const ctx = await browser.newContext({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const scaled = svg.replace('width="1024" height="1024"', `width="${size}" height="${size}"`);
  await page.setContent(`<!doctype html><html><body style="margin:0;padding:0;background:transparent">${scaled}</body></html>`);
  await page.screenshot({ path: `${DIR}/${file}`, omitBackground: !!transparent, clip: { x: 0, y: 0, width: size, height: size } });
  await ctx.close();
  console.log('wrote', file, size);
}

await render(fullSvg(), 1024, 'icon.png', false);
await render(markSvg(), 1024, 'icon-foreground.png', true);
await render(markSvg(), 1024, 'splash-icon.png', true);
await render(fullSvg(), 196, 'favicon.png', false);
await render(markSvg(), 1024, 'android-icon-monochrome.png', true);

await browser.close();
console.log('done.');
