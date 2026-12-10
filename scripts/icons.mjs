// Генерирует PNG-иконки PWA из public/favicon.svg. Запуск: node scripts/icons.mjs
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { browserPath } from './browser.mjs';

const svg = readFileSync(new URL('../public/favicon.svg', import.meta.url), 'utf8');
const browser = await chromium.launch({ executablePath: browserPath() });
const page = await browser.newPage();
const jobs = [
  ['icon-192.png', 192, 0, 120],
  ['icon-512.png', 512, 0, 120],
  ['apple-touch-icon.png', 180, 0, 0],
  ['icon-512-maskable.png', 512, 0.1, 0]
];
for (const [name, size, pad, radius] of jobs) {
  const inner = svg.replace('rx="120"', `rx="${radius}"`);
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent"><div style="width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;background:${pad ? '#1f4a3d' : 'transparent'}"><div style="width:${size * (1 - pad * 2)}px;height:${size * (1 - pad * 2)}px">${inner.replace('<svg ', '<svg width="100%" height="100%" ')}</div></div></body></html>`);
  await page.screenshot({ path: `public/${name}`, omitBackground: radius > 0 });
}
await browser.close();
console.log('icons ok');
