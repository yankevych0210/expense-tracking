// Сквозная проверка логики через UI на демо-данных.
// Запуск: npm run dev  (в другом окне), затем npm run test:smoke   (URL=... чтобы сменить адрес)
// Если есть private/*.json — дополнительно проверяет восстановление из резервной копии.
import { chromium } from 'playwright';
import { existsSync, readdirSync } from 'node:fs';
import { browserPath } from './browser.mjs';

const URL = process.env.URL ?? 'http://localhost:5173/';
const b = await chromium.launch({ executablePath: browserPath() });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU', acceptDownloads: true });
const p = await ctx.newPage();
// Подменяем Badging API, чтобы проверить число на иконке
await p.addInitScript(() => {
  window.__badge = null;
  navigator.setAppBadge = n => { window.__badge = n; return Promise.resolve(); };
  navigator.clearAppBadge = () => { window.__badge = 0; return Promise.resolve(); };
});
const errors = [];
p.on('pageerror', e => errors.push(e.message));
let failed = 0;
const num = s => Number(s.replace('−', '-').replace(/[^\d-]/g, ''));
const hero = async () => num(await p.locator('.hero-value').innerText());
const stat = async i => num(await p.locator('.hs-value').nth(i).innerText());
const expect = (name, got, want) => {
  const ok = Math.abs(got - want) <= 1;
  if (!ok) failed++;
  console.log(`${ok ? '✓' : '✗'} ${name}: ${got}${ok ? '' : ' (ожидалось ' + want + ')'}`);
};
const go = async tab => {
  await p.evaluate(t => { location.hash = t; }, tab);
  await p.reload();
  await p.waitForSelector('.content');
  await p.waitForTimeout(300);
};
const fresh = async () => {
  await p.goto(URL);
  await p.evaluate(() => new Promise(r => { const q = indexedDB.deleteDatabase('kopilka'); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
  await p.reload();
};

await fresh();
await p.getByText('Посмотреть на примере').click();
await p.waitForSelector('.hero');
const cash0 = await stat(0), recv0 = await stat(1), pay0 = await stat(2), free0 = await hero();
expect('Свободно = на счетах + придёт − к оплате', free0, cash0 + recv0 - pay0);

// Отметка расхода: деньги уходят со счёта, «свободно» не меняется
await go('plan');
const row = p.locator('.plan-row', { hasText: 'Спортзал' });
await row.locator('.check').click();
await p.waitForTimeout(300);
await go('overview');
expect('Свободно после оплаты по плану', await hero(), free0);
expect('На счетах после оплаты 900', await stat(0), cash0 - 900);

// Внеплановая трата уменьшает «свободно»
await p.locator('.tab-fab').click();
await p.locator('.amount-input input').fill('350');
await p.locator('.cat-pick', { hasText: 'Продукты' }).click();
await p.getByRole('button', { name: 'Записать' }).click();
await p.waitForTimeout(400);
expect('Свободно после внеплановой траты 350', await hero(), free0 - 350);

// Снятие отметки возвращает деньги
await go('plan');
await p.locator('.plan-row', { hasText: 'Спортзал' }).locator('.check').click();
await p.waitForTimeout(300);
await go('overview');
expect('На счетах после снятия отметки', await stat(0), cash0 - 350);

// Оплата рассрочки двигает счётчик платежей
await go('plan');
await p.locator('.plan-row', { hasText: 'Телефон в рассрочку' }).locator('.check').click();
await p.waitForTimeout(300);
await go('accounts');
const instText = await p.locator('.inst-foot').first().innerText();
expect('Платежей по рассрочке после оплаты', num(instText.split('из')[0]), 5);

// Новый период переносит регулярные статьи и рассрочку
await go('overview');
await p.locator('.period-btn').click();
await p.getByRole('button', { name: /Новый период/ }).click();
await p.getByRole('button', { name: 'Создать период' }).click();
await p.waitForTimeout(500);
await go('plan');
expect('Расходов в новом периоде (6 регулярных + рассрочка)', await p.locator('.plan-row').count(), 7);

// ── Быстрые траты ──
await go('overview');
const freeQ = await hero();
await p.locator('.quick-chip', { hasText: 'Кофе' }).first().click();
await p.waitForTimeout(400);
expect('Быстрая трата «Кофе» одним касанием', await hero(), freeQ - 85);

// Закрепить новую трату из формы
await p.locator('.tab-fab').click();
await p.locator('.amount-input input').fill('150');
await p.locator('.cat-pick', { hasText: 'Кафе' }).click();
await p.getByPlaceholder('Например: Сильпо').fill('Шаурма');
await p.locator('.switch-row', { hasText: 'Закрепить' }).click();
await p.getByRole('button', { name: 'Записать' }).click();
await p.waitForTimeout(400);
expect('Закреплённая трата появилась в полосе', await p.locator('.quick-chip:not(.is-suggested)', { hasText: 'Шаурма' }).count(), 1);

// ── Свайпы (эмуляция касания) ──
const swipe = async (locator, dx) => {
  await locator.evaluate((el, dx) => {
    const r = el.getBoundingClientRect();
    const y = r.top + r.height / 2, x0 = r.left + r.width / 2;
    const ev = (type, x) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', clientX: x, clientY: y, isPrimary: true }));
    ev('pointerdown', x0);
    for (let i = 1; i <= 8; i++) ev('pointermove', x0 + (dx * i) / 8);
    ev('pointerup', x0 + dx);
  }, dx);
  await p.waitForTimeout(400);
};
await go('overview');
const cashS = await stat(0);
await go('plan');
await swipe(p.locator('.swipe-content', { hasText: 'Подписки' }), 140);
await go('overview');
expect('Свайп вправо по статье = оплачено', await stat(0), cashS - 450);

await go('plan');
const before = await p.locator('.plan-row').count();
await swipe(p.locator('.swipe-content', { hasText: 'Отложить на отпуск' }), -170);
expect('Свайп влево открывает действия', await p.locator('.swipe-action').count(), 2);
await p.locator('.swipe-action', { hasText: 'Удалить' }).click();
await p.waitForTimeout(400);
expect('Удаление из свайпа', await p.locator('.plan-row').count(), before - 1);

await go('transactions');
await p.getByRole('tab', { name: 'Всё время' }).click();
await p.waitForTimeout(200);
const txBefore = await p.locator('.tx-row').count();
await swipe(p.locator('.swipe-content', { hasText: 'Шаурма' }).first(), 140);
expect('Свайп вправо по операции = повторить', await p.locator('.tx-row').count(), txBefore + 1);

// Короткий свайп не срабатывает
await go('plan');
const cashBefore = await p.locator('.plan-row.is-done').count();
await swipe(p.locator('.swipe-content', { hasText: 'Интернет' }), 40);
expect('Короткий свайп ничего не делает', await p.locator('.plan-row.is-done').count(), cashBefore);

// ── Напоминания ──
await go('overview');
const bellText = await p.locator('.bell-count').innerText().catch(() => '0');
const bell = Number(bellText);
await p.locator('.topbar-bell').click();
await p.waitForTimeout(400);
expect('Колокольчик = строк в напоминаниях', await p.locator('.sheet .plan-row').count(), bell);
const urgent = await p.locator('.sheet .rem-section').filter({ hasNotText: /ближайшие|Завтра/ }).locator('.plan-row').count();
expect('Значок на иконке = просрочено + сегодня', await p.evaluate(() => window.__badge ?? 0), urgent);

const calLabel = await p.locator('.sheet-foot .btn-primary').innerText();
const calN = num(calLabel.split('(')[1] || '0');
const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('.sheet-foot .btn-primary').click()]);
const ics = await (await import('node:fs/promises')).readFile(await dl.path(), 'utf8');
expect('Событий в календаре = числу на кнопке', (ics.match(/BEGIN:VEVENT/g) || []).length, calN);
expect('У каждого события есть будильник', (ics.match(/BEGIN:VALARM/g) || []).length >= calN ? 1 : 0, 1);
const long = ics.split('\r\n').filter(l => Buffer.byteLength(l, 'utf8') > 75).length;
expect('Строки .ics ≤ 75 байт (RFC 5545)', long, 0);
expect('Переводы строк CRLF', ics.includes('\n') && !/[^\r]\n/.test(ics) ? 1 : 0, 1);

// Оплата из напоминаний уменьшает счётчик
if (bell > 0) {
  await p.locator('.sheet .plan-row .check').first().click();
  await p.waitForTimeout(400);
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  const after = Number(await p.locator('.bell-count').innerText().catch(() => '0'));
  expect('Счётчик после оплаты из напоминаний', after, bell - 1);
}

// Личная резервная копия (только если лежит локально в private/)
const backup = existsSync('private') && readdirSync('private').find(f => f.endsWith('.json'));
if (backup) {
  await fresh();
  await p.locator('input[type=file]').setInputFiles(`private/${backup}`);
  await p.waitForSelector('.hero');
  const f = await hero();
  expect(`Восстановление ${backup}: свободно = формуле`, f, (await stat(0)) + (await stat(1)) - (await stat(2)));
}

console.log(errors.length ? 'ОШИБКИ: ' + errors.join(' | ') : 'Ошибок в консоли нет');
await b.close();
process.exit(failed || errors.length ? 1 : 0);
