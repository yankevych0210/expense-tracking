// Сквозная проверка синхронизации: два «устройства» (отдельные профили браузера).
// Запуск: npm run dev (в другом окне), затем npm run test:sync   (URL=... чтобы сменить адрес)
import { chromium } from 'playwright';
import { browserPath } from './browser.mjs';
import jsQR from 'jsqr';

const URL = process.env.URL ?? 'http://localhost:5173/';
// Поддельная камера — чтобы проверить, что сканер QR запускается
const b = await chromium.launch({ executablePath: browserPath(), args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const errors = [];
let failed = 0;
const num = s => Number(s.replace('−', '-').replace(/[^\d-]/g, ''));
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ': ' + detail : ''}`);
};

async function device(name, path = '') {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write', 'camera'], { origin: new globalThis.URL(URL).origin });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(`${name}: ${e.message}`));
  await p.goto(URL + path);
  return { ctx, p };
}

const go = async (p, tab) => {
  await p.evaluate(t => { location.hash = t; }, tab);
  await p.reload();
  await p.waitForSelector('.content');
  await p.waitForTimeout(300);
};
const hero = async p => {
  await go(p, 'overview');
  return num(await p.locator('.hero-value').innerText());
};
/** Синхронизировать сейчас и дождаться окончания */
const sync = async p => {
  await go(p, 'settings');
  await p.locator('#sync').getByRole('button', { name: 'Синхронизировать' }).click();
  await p.locator('#sync .sync-status.is-ok').waitFor({ timeout: 10000 });
};
const count = (p, table) => p.evaluate(t => new Promise(r => {
  const q = indexedDB.open('kopilka');
  q.onsuccess = () => { const c = q.result.transaction(t).objectStore(t).count(); c.onsuccess = () => { r(c.result); q.result.close(); }; };
}), table);

// ── A: демо-данные, включаем синхронизацию ──
const A = await device('A');
await A.p.getByText('Посмотреть на примере').click();
await A.p.waitForSelector('.hero');
await go(A.p, 'settings');
await A.p.locator('#sync').getByRole('button', { name: 'Включить' }).click();
const codeEl = A.p.getByTestId('sync-code');
await codeEl.waitFor({ timeout: 10000 });
const code = (await codeEl.innerText()).trim();
check('Код синхронизации показан', /^([A-Z2-7]{4}-){5}[A-Z2-7]{4}$/.test(code), code.replace(/[A-Z2-7]/g, '•'));
await A.p.locator('#sync .sync-status.is-ok').waitFor();
check('Очередь A отправлена', (await count(A.p, 'outbox')) === 0);

// ── B: подключается кодом со стартового экрана (вводим в нижнем регистре и с пробелами) ──
const B = await device('B');
await B.p.getByText('Подключить к другому устройству').click();
await B.p.locator('#sync-code').fill(code.toLowerCase().replace(/-/g, ' '));
await B.p.getByRole('button', { name: 'Подключить' }).click();
await B.p.waitForSelector('.hero', { timeout: 10000 });
const heroA = await hero(A.p);
check('B получил те же данные (свободно)', (await hero(B.p)) === heroA, `${heroA}`);
for (const t of ['accounts', 'planItems', 'transactions', 'categories', 'goals']) {
  const [a, bb] = [await count(A.p, t), await count(B.p, t)];
  check(`  ${t}: ${a} = ${bb}`, a === bb);
}

// ── Изменение на A приходит на B ──
await go(A.p, 'overview');
await A.p.locator('.quick-chip', { hasText: 'Кофе' }).first().click();
await A.p.waitForTimeout(300);
await sync(A.p);
await sync(B.p);
check('Трата на A видна на B', (await hero(B.p)) === heroA - 85);

// ── Цель: отметка на B приходит на A ──
await go(B.p, 'accounts');
await B.p.locator('.goal', { hasText: 'Новый ноутбук' }).getByRole('button', { name: 'Отложить' }).click();
await B.p.locator('.sheet .input-affix input').fill('1000');
await B.p.locator('.sheet-foot').getByRole('button', { name: 'Отложить' }).click();
await B.p.waitForTimeout(300);
await sync(B.p);
await sync(A.p);
await go(A.p, 'accounts');
check('Цель: отложено на B видно на A', (await A.p.locator('.goal', { hasText: 'Новый ноутбук' }).locator('.goal-amounts').innerText()).replace(/\s/g, '').startsWith('13000'));

// ── Изменение на B (оплата статьи) приходит на A ──
await go(B.p, 'plan');
const rowB = B.p.locator('.plan-row:not(.is-done)').first();
const title = (await rowB.locator('.plan-title').innerText().catch(() => '')) || '';
await rowB.locator('.check').click();
await B.p.waitForTimeout(300);
const doneB = await B.p.locator('.plan-row.is-done').count();
await sync(B.p);
await sync(A.p);
await go(A.p, 'plan');
check(`Оплата «${title}» на B видна на A`, (await A.p.locator('.plan-row.is-done').count()) === doneB);

// ── Удаление на A уходит на B ──
const txA = await count(A.p, 'transactions');
await go(A.p, 'transactions');
await A.p.getByText('Всё время').click().catch(() => {});
await A.p.locator('.tx-row').first().click();
await A.p.getByRole('button', { name: 'Удалить операцию' }).click();
await A.p.waitForTimeout(400);
check('Операция удалена на A', (await count(A.p, 'transactions')) === txA - 1);
await sync(A.p);
await sync(B.p);
check('Удаление дошло до B', (await count(B.p, 'transactions')) === txA - 1);

// ── Тема у каждого своя ──
await go(A.p, 'settings');
await A.p.getByRole('tab', { name: 'Тёмная' }).click();
await sync(A.p);
await sync(B.p);
check('Тема A не переехала на B', (await B.p.evaluate(() => document.documentElement.dataset.theme)) !== 'dark');

// ── Офлайн: правка копится и уходит при появлении сети ──
await go(A.p, 'overview');
await A.ctx.setOffline(true);
await A.p.locator('.quick-chip', { hasText: 'Обед' }).first().click();
await A.p.waitForTimeout(300);
await A.p.evaluate(() => window.dispatchEvent(new Event('online'))).catch(() => {});
check('Офлайн: изменение ждёт в очереди', (await count(A.p, 'outbox')) > 0);
await A.ctx.setOffline(false);
await sync(A.p);
await sync(B.p);
check('После появления сети трата дошла до B', (await hero(B.p)) === (await hero(A.p)));

// ── Одновременные правки одной статьи: побеждает последняя ──
await go(A.p, 'settings');
await A.p.locator('.rate input').first().fill('41');
await A.p.locator('.rate input').first().blur();
await A.p.waitForTimeout(200);
await go(B.p, 'settings');
await B.p.locator('.rate input').first().fill('42');
await B.p.locator('.rate input').first().blur();
await B.p.waitForTimeout(200);
await sync(A.p);
await sync(B.p);
await sync(A.p);
await go(A.p, 'settings');
await go(B.p, 'settings');
const rA = await A.p.locator('.rate input').first().inputValue();
const rB = await B.p.locator('.rate input').first().inputValue();
check('Конфликт: сошлись к последней правке (42)', rA === '42' && rB === '42', `${rA} / ${rB}`);

// ── QR-код: читается и ведёт на подключение ──
await go(A.p, 'settings');
await A.p.locator('#sync').getByRole('button', { name: 'Показать' }).click();
const pixels = await A.p.locator('#sync svg.qr').evaluate(async svg => {
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg).replaceAll('var(--qr-light)', '#fff').replaceAll('var(--qr-dark)', '#000'));
  await img.decode();
  const c = document.createElement('canvas');
  c.width = c.height = 400;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, 400, 400);
  return Array.from(ctx.getImageData(0, 0, 400, 400).data);
});
const qr = jsQR(Uint8ClampedArray.from(pixels), 400, 400);
const link = qr?.data ?? '';
check('QR читается и содержит ссылку с кодом', link.startsWith(URL.replace(/\/$/, '')) && link.includes('#join=' + code.replace(/-/g, '')));
const Q = await device('Q', link.slice(link.indexOf('#')));
await Q.p.locator('#sync-code').waitFor();
check('Ссылка из QR открывает подключение с готовым кодом', (await Q.p.locator('#sync-code').inputValue()) === code);
check('Код убран из адреса', !(await Q.p.evaluate(() => location.href)).includes('join='));
await Q.p.getByRole('button', { name: 'Подключить' }).click();
await Q.p.waitForSelector('.hero', { timeout: 10000 });
check('Подключение по QR: те же данные', (await hero(Q.p)) === (await hero(A.p)));

// Сканер: камера включается, закрывается без ошибок
const S = await device('S');
await S.p.getByText('Подключить к другому устройству').click();
await S.p.getByText('Сканировать QR-код').click();
await S.p.locator('.scanner').waitFor();
await S.p.waitForFunction(() => document.querySelector('.scanner-video')?.readyState >= 2, null, { timeout: 8000 }).catch(() => {});
check('Сканер: камера показывает видео', await S.p.evaluate(() => document.querySelector('.scanner-video')?.readyState >= 2));
await S.p.getByRole('button', { name: 'Закрыть сканер' }).click();
check('Сканер закрывается', (await S.p.locator('.scanner').count()) === 0);

// ── Неверный код ──
const C = await device('C');
await C.p.getByText('Подключить к другому устройству').click();
await C.p.locator('#sync-code').fill('AAAA-BBBB-CCCC-DDDD-EEEE-FFFF');
await C.p.getByRole('button', { name: 'Подключить' }).click();
await C.p.locator('.sync-error').waitFor();
check('Неверный код → понятная ошибка', /ничего не найдено/.test(await C.p.locator('.sync-error').innerText()));

// ── Отключение: данные остаются, изменения больше не уходят ──
await go(B.p, 'settings');
await B.p.getByText('Отключить на этом устройстве').click();
await B.p.locator('.sheet').getByRole('button', { name: 'Отключить' }).click();
await B.p.waitForTimeout(300);
check('После отключения данные на месте', (await count(B.p, 'transactions')) === (await count(A.p, 'transactions')));
check('Кнопка «Включить» снова доступна', await B.p.locator('#sync').getByRole('button', { name: 'Включить' }).isVisible());

console.log(errors.length ? 'ОШИБКИ: ' + errors.join(' | ') : 'Ошибок в консоли нет');
await b.close();
process.exit(failed || errors.length ? 1 : 0);
