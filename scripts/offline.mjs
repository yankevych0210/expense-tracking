// Проверка офлайн-режима PWA: загрузить, дождаться service worker, отключить сеть, перезагрузить.
// Запуск: URL=https://... node scripts/offline.mjs
import { chromium } from 'playwright';
import { browserPath } from './browser.mjs';
const URL = process.env.URL ?? 'http://localhost:4173/';
const b = await chromium.launch({ executablePath: browserPath() });
const ctx = await b.newContext();
const p = await ctx.newPage();
await p.goto(URL);
await p.evaluate(() => navigator.serviceWorker.ready);
await p.reload();
await p.waitForTimeout(1500);
await p.getByText('Посмотреть на примере').click();
await p.waitForSelector('.hero');
await ctx.setOffline(true);
await p.reload();
const ok = await p.locator('.hero-value').isVisible({ timeout: 5000 }).catch(() => false);
console.log(ok ? '✓ Офлайн: приложение открылось, данные на месте' : '✗ Офлайн не работает');
await b.close();
process.exit(ok ? 0 : 1);
