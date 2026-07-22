/**
 * 从本地 dev server 的 manifest 里取出当前 tunnel 地址,打印 exp:// URL 并生成二维码 PNG。
 * 前提:`expo start --tunnel` 在跑。用法:node scripts/tunnel-qr.mjs
 */
import { mkdirSync } from 'node:fs';

import { chromium } from 'playwright';
import QRCode from 'qrcode';

const OUT = 'docs/shots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext();
// 用 iOS 平台头请求 manifest,里面含 tunnel host
const res = await ctx.request.get('http://localhost:8081', {
  headers: { 'expo-platform': 'ios', accept: 'application/expo+json,application/json' },
});
const text = await res.text();
await browser.close();

const m = text.match(/[a-z0-9-]+\.exp\.direct/);
if (!m) {
  console.log('没找到 tunnel 地址,manifest 片段:', text.slice(0, 300));
  process.exit(1);
}
const host = m[0];
const url = `exp://${host}`;
console.log('TUNNEL_URL=' + url);
await QRCode.toFile(`${OUT}/expo-qr.png`, url, { width: 640, margin: 2 });
console.log('shot expo-qr.png');
