// Скриншоты основных экранов для визуальной проверки.
// Запуск: npm run build && npx vite preview --port 4173 & node scripts/shots.mjs
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { browserPath } from './browser.mjs';

const URL = process.env.URL ?? 'http://localhost:4173/';
const OUT = 'screenshots';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: browserPath() });

async function run(name, viewport, theme) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: theme, locale: 'ru-RU', timezoneId: 'Europe/Kyiv', hasTouch: viewport.width < 600, isMobile: viewport.width < 600 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.stack || e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  await page.goto(URL);
  await page.getByText('Посмотреть на примере').click();
  await page.waitForSelector('.hero');
  await page.waitForTimeout(400);
  const shot = async (n, full = true) => { await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${name}-${n}.png`, fullPage: full }); };
  await shot('1-overview');
  for (const [tab, n] of [['plan', '2-plan'], ['transactions', '3-tx'], ['accounts', '4-accounts'], ['settings', '5-settings']]) {
    await page.evaluate(t => { location.hash = t; }, tab);
    await page.reload();
    await page.waitForSelector('.content');
    await shot(n);
  }
  await page.evaluate(() => { location.hash = 'plan'; });
  await page.reload();
  await page.locator('.plan-row').first().click();
  await shot('6-plan-sheet', false);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.locator('.plan-row .check').nth(1).click();
  await page.waitForTimeout(300);
  await shot('7-after-check');
  await page.locator(viewport.width < 960 ? '.tab-fab' : '.sidebar-add').click();
  await shot('8-add-sheet', false);
  await page.keyboard.press('Escape');
  await page.evaluate(() => { location.hash = 'overview'; });
  await page.reload();
  await page.getByRole('button', { name: 'Как считается «Свободно»' }).click();
  await shot('9-free-sheet', false);
  await page.evaluate(() => { location.hash = 'settings'; });
  await page.reload();
  await page.locator('.list-row', { hasText: 'Кафе' }).first().click();
  await shot('10-category-sheet', false);
  await page.keyboard.press('Escape');
  await page.evaluate(() => { location.hash = 'accounts'; });
  await page.reload();
  await page.locator('.goal-main', { hasText: 'Новый ноутбук' }).click();
  await shot('11-goal-sheet', false);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.locator('.goal', { hasText: 'Новый ноутбук' }).getByRole('button', { name: 'Отложить' }).click();
  await shot('12-goal-money', false);
  await page.keyboard.press('Escape');
  await page.evaluate(() => { location.hash = 'overview'; });
  await page.reload();
  await page.locator('.forecast').scrollIntoViewIfNeeded();
  const fc = page.locator('.fc-chart').first();
  const fb = await fc.boundingBox();
  await page.mouse.move(fb.x + fb.width * 0.45, fb.y + fb.height / 2);
  await page.waitForTimeout(200);
  await page.locator('.forecast').screenshot({ path: `${OUT}/${name}-13-forecast-card.png` });
  await page.locator('.forecast').getByRole('button', { name: 'Подробнее' }).click();
  await shot('14-forecast-sheet', false);
  await page.keyboard.press('Escape');
  await page.evaluate(() => { location.hash = 'settings'; });
  await page.reload();
  await page.getByRole('button', { name: /Экспорт в CSV/ }).click();
  await shot('15-export', false);
  await page.keyboard.press('Escape');
  await page.evaluate(() => { location.hash = 'plan'; });
  await page.reload();
  await page.getByRole('button', { name: 'По месяцам' }).click();
  await page.locator('.compare').waitFor();
  await page.locator('.cmp-col').nth(1).click();
  await shot('16-compare', false);
  await page.locator('.sheet-body').evaluate(e => e.scrollTo(0, 700));
  await shot('17-compare-tables', false);
  await page.keyboard.press('Escape');
  await page.evaluate(() => { location.hash = 'overview'; });
  await page.reload();
  await page.locator('.hero-now').click();
  await shot('18-available', false);
  await page.keyboard.press('Escape');
  await page.evaluate(() => { location.hash = 'accounts'; });
  await page.reload();
  await page.locator('.trend').scrollIntoViewIfNeeded();
  const tb = await page.locator('.trend-chart').boundingBox();
  await page.mouse.move(tb.x + tb.width * 0.4, tb.y + tb.height / 2);
  await page.waitForTimeout(200);
  await page.locator('.trend').screenshot({ path: `${OUT}/${name}-19-trend.png` });
  console.log(name, errors.length ? 'ERRORS: ' + errors.join(' | ') : 'no errors');
  await ctx.close();
}

await run('m', { width: 390, height: 844 }, 'light');
await run('d', { width: 1440, height: 900 }, 'dark');
if (process.env.ALL) {
  await run('md', { width: 390, height: 844 }, 'dark');
  await run('dl', { width: 1440, height: 900 }, 'light');
}
await browser.close();
