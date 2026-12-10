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
const same = (name, got, want) => { const ok = got === want; if (!ok) failed++; console.log(`${ok ? '✓' : '✗'} ${name}: ${got}${ok ? '' : ' (ожидалось ' + want + ')'}`); };
const readSettingsLike = (store, key) => p.evaluate(([store, key]) => new Promise(res => {
  const q = indexedDB.open('kopilka');
  q.onsuccess = () => { const g = q.result.transaction(store).objectStore(store).get(key); g.onsuccess = () => { res(g.result); q.result.close(); }; };
}), [store, key]);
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
  // удаление базы может быть заблокировано открытым соединением — повторяем, пока не увидим стартовый экран
  for (let i = 0; i < 4; i++) {
    await p.goto(URL);
    await p.evaluate(() => new Promise(r => { const q = indexedDB.deleteDatabase('kopilka'); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
    await p.reload();
    if (await p.getByText('Посмотреть на примере').waitFor({ timeout: 4000 }).then(() => true, () => false)) return;
  }
  throw new Error('Не удалось сбросить базу');
};

await fresh();
await p.getByText('Посмотреть на примере').click();
await p.waitForSelector('.hero');
const cash0 = await stat(0), recv0 = await stat(1), pay0 = await stat(2), free0 = await hero();
expect('Демо: подсказки про балансы нет', await p.locator('.balance-setup').count(), 0);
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

// ── Иконки вместо эмодзи и подсказки ──
const emojiOnScreen = () => p.evaluate(() => (document.body.innerText.match(/\p{Extended_Pictographic}/gu) || []).join(''));
for (const tab of ['overview', 'plan', 'transactions', 'accounts', 'settings']) {
  await go(tab);
  same(`Нет эмодзи на экране «${tab}»`, await emojiOnScreen(), '');
}
await go('overview');
expect('Значки категорий — иконки (svg)', await p.locator('.cat-badge svg').count() > 0 ? 1 : 0, 1);
// «Свободно» объясняется на цифрах пользователя
await p.getByRole('button', { name: 'Как считается «Свободно»' }).click();
await p.locator('.free-explain').waitFor();
expect('Расчёт «Свободно» = главному числу', num(await p.locator('.fe-total .fe-val').innerText()), await p.evaluate(() => Number(document.querySelector('.hero-value').textContent.replace('−', '-').replace(/[^\d-]/g, ''))));
await p.locator('.sheet').getByRole('button', { name: 'Понятно' }).click();
await p.waitForTimeout(300);
// подсказка «Обзора»: скрыть → не возвращается → сброс в настройках возвращает
expect('Подсказка на «Обзоре» при первом заходе', await p.locator('.tip', { hasText: 'Главное число' }).count(), 1);
await p.locator('.tip', { hasText: 'Главное число' }).getByRole('button', { name: 'Понятно' }).click();
await go('overview');
expect('Скрытая подсказка не возвращается', await p.locator('.tip', { hasText: 'Главное число' }).count(), 0);
for (const [tab, text] of [['plan', 'чек-лист'], ['transactions', 'реальные движения'], ['accounts', 'где лежат деньги']]) {
  await go(tab);
  if (tab === 'transactions') { await p.getByRole('tab', { name: 'Всё время' }).click(); await p.waitForTimeout(200); }
  expect(`Подсказка на «${tab}»`, await p.locator('.tip', { hasText: text }).count(), 1);
}
await go('settings');
await p.getByRole('button', { name: 'Показать подсказки заново' }).click();
await go('overview');
expect('«Показать подсказки заново» возвращает их', await p.locator('.tip', { hasText: 'Главное число' }).count(), 1);
// выбор иконки категории
await go('settings');
await p.locator('.list-row', { hasText: 'Кафе и досуг' }).click();
await p.locator('.sheet .icon-pick[aria-label="Кино"]').click();
await p.locator('.sheet').getByRole('button', { name: 'Сохранить' }).click();
await p.waitForTimeout(300);
same('Иконка категории сохранилась', (await readSettingsLike('categories', 'c_cafe')).icon, 'movies');
// старая категория с эмодзи (копия/синхронизация до v0.11) показывается иконкой
await p.evaluate(() => new Promise(res => { const q = indexedDB.open('kopilka'); q.onsuccess = () => { const tx = q.result.transaction('categories', 'readwrite'); const st = tx.objectStore('categories'); const g = st.get('c_pets'); g.onsuccess = () => { const v = g.result; delete v.icon; v.emoji = '🐶'; st.put(v); }; tx.oncomplete = () => { q.result.close(); res(); }; }; }));
await go('settings');
const petRow = p.locator('.list-row', { hasText: 'Питомец' });
same('Старая категория с эмодзи — иконкой, без эмодзи', (await petRow.locator('.cat-badge svg').count()) === 1 && !(/\p{Extended_Pictographic}/u.test(await petRow.innerText())), true);

// ── Напоминание о резервной копии раз в неделю ──
const patchSettings = patch => p.evaluate(patch => new Promise((res, rej) => {
  const q = indexedDB.open('kopilka');
  q.onsuccess = () => {
    const tx = q.result.transaction('settings', 'readwrite');
    const st = tx.objectStore('settings');
    const g = st.get('main');
    g.onsuccess = () => { const v = g.result; for (const [k, val] of Object.entries(patch)) v[k] = { ...v[k], ...val }; st.put(v); };
    tx.oncomplete = () => { q.result.close(); res(); };
    tx.onerror = () => rej(tx.error);
  };
}), patch);
const readSettings = () => p.evaluate(() => new Promise(res => {
  const q = indexedDB.open('kopilka');
  q.onsuccess = () => { const g = q.result.transaction('settings').objectStore('settings').get('main'); g.onsuccess = () => { res(g.result); q.result.close(); }; };
}));
await go('overview');
{
  const st = await readSettings();
  const wk = (st.backup?.remindAfter ?? 0) - Date.now();
  same('Копия: первое напоминание через неделю', wk > 6.9 * 86400e3 && wk <= 7 * 86400e3, true);
  expect('Копия: сразу не напоминает', await p.locator('.backup-nudge').count(), 0);
  await patchSettings({ backup: { remindAfter: Date.now() - 1000 } });
  await go('overview');
  expect('Копия: через неделю напоминание на «Обзоре»', await p.locator('.backup-nudge').count(), 1);
  same('  «ещё не делали»', (await p.locator('.backup-nudge').innerText()).includes('ещё не делали'), true);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('.backup-nudge').getByRole('button', { name: 'Скачать копию' }).click()]);
  const file = JSON.parse(await (await import('node:fs/promises')).readFile(await dl.path(), 'utf8'));
  same('Копия: файл — резервная копия Копилки', file.app === 'kopilka' && Array.isArray(file.transactions), true);
  await p.waitForTimeout(400);
  expect('После скачивания напоминание скрылось', await p.locator('.backup-nudge').count(), 0);
  const st2 = await readSettings();
  same('Следующее — через неделю', Math.round((st2.backup.remindAfter - st2.backup.lastAt) / 86400e3), 7);
  await go('settings');
  same('В настройках: «Последняя: сегодня»', await p.getByTestId('backup-last').innerText(), 'Последняя: сегодня');
  await patchSettings({ backup: { remindAfter: Date.now() - 1000, lastAt: Date.now() - 9 * 86400e3 } });
  await go('overview');
  same('Текст «9 дней назад»', (await p.locator('.backup-nudge').innerText()).includes('9 дней назад'), true);
  await p.getByRole('button', { name: 'Напомнить завтра' }).click();
  await p.waitForTimeout(300);
  expect('«Напомнить завтра» скрывает', await p.locator('.backup-nudge').count(), 0);
  const st3 = await readSettings();
  same('  и откладывает на сутки', Math.round((st3.backup.remindAfter - Date.now()) / 3600e3), 24);
  await go('settings');
  await p.locator('.switch-row', { hasText: 'Напоминать о копии' }).click();
  await patchSettings({ backup: { remindAfter: Date.now() - 1000 } });
  await go('overview');
  expect('Выключенное напоминание не показывается', await p.locator('.backup-nudge').count(), 0);
  await go('settings');
  await p.locator('.switch-row', { hasText: 'Напоминать о копии' }).click();
}

// ── Свой порядок статей: перетаскивание ──
await go('plan');
await p.getByRole('tab', { name: 'Свой' }).click();
await p.waitForTimeout(200);
// подсказки сдвигают список вниз — скрыть, чтобы ручки были на экране
while (await p.locator('.tip-ok').count()) { await p.locator('.tip-ok').first().click(); await p.waitForTimeout(150); }
const titles = () => p.locator('.group-manual .plan-title').allInnerTexts();
const t0 = await titles();
expect('Свой порядок: ручка у каждой статьи', await p.locator('.group-manual .drag-handle').count(), t0.length);
// мышь: первую статью — на место третьей
{
  const h = p.locator('.group-manual .drag-handle').first();
  const b0 = await h.boundingBox();
  // сместить центр первой строки чуть ниже центра третьей
  const c = await p.locator('.group-manual .sort-item').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; }));
  const dy = c[2] - c[0] + 6;
  await p.mouse.move(b0.x + b0.width / 2, b0.y + b0.height / 2);
  await p.mouse.down();
  for (let i = 1; i <= 10; i++) await p.mouse.move(b0.x + b0.width / 2, b0.y + b0.height / 2 + (dy * i) / 10);
  await p.mouse.up();
  await p.waitForTimeout(500);
}
const want1 = [t0[1], t0[2], t0[0], ...t0.slice(3)];
same('Перетаскивание мышью: 1-я → 3-я', (await titles()).join(' | '), want1.join(' | '));
await go('plan');
same('Порядок сохранился после перезагрузки', (await titles()).join(' | '), want1.join(' | '));
// палец (touch): последнюю — наверх; свайп не срабатывает, статья не отмечается
{
  const doneBefore = await p.locator('.group-manual .plan-row.is-done').count();
  const h = p.locator('.group-manual .drag-handle').last();
  await h.scrollIntoViewIfNeeded();
  await h.evaluate(el => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y0 = r.top + r.height / 2;
    const first = document.querySelector('.group-manual .sort-item').getBoundingClientRect();
    const dy = first.top - y0 - 4;
    const ev = (type, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 9, pointerType: 'touch', clientX: x, clientY: y, isPrimary: true, button: 0 }));
    ev('pointerdown', y0);
    for (let i = 1; i <= 12; i++) ev('pointermove', y0 + (dy * i) / 12);
    ev('pointerup', y0 + dy);
  });
  await p.waitForTimeout(500);
  const t2 = await titles();
  same('Перетаскивание пальцем: последняя → первая', t2[0], want1[want1.length - 1]);
  expect('Перетаскивание не отмечает оплату', await p.locator('.group-manual .plan-row.is-done').count(), doneBefore);
}
// клавиатура: вторую статью — вниз стрелкой
{
  const before = await titles();
  await p.locator('.group-manual .drag-handle').nth(1).focus();
  await p.keyboard.press('ArrowDown');
  await p.waitForTimeout(400);
  const after = await titles();
  same('Стрелка ↓ на ручке сдвигает статью', [after[1], after[2]].join(' | '), [before[2], before[1]].join(' | '));
  same('Фокус остаётся на ручке', await p.evaluate(() => document.activeElement?.classList.contains('drag-handle')), true);
  await p.keyboard.press('Enter');
  same('Enter на ручке не открывает статью', await p.locator('.sheet').count(), 0);
}
// новый порядок виден в соседнем виде по категориям? — нет, там авто; проверяем фильтр «Открытые» + перетаскивание
await p.locator('.chip', { hasText: 'Открытые' }).click();
await p.waitForTimeout(200);
{
  const vis = await titles();
  const h = p.locator('.group-manual .drag-handle').nth(1);
  await h.focus();
  await p.keyboard.press('ArrowUp');
  await p.waitForTimeout(400);
  same('С фильтром: перемещение среди видимых', (await titles())[0], vis[1]);
}
await p.locator('.chip', { hasText: 'Все' }).click();
await p.getByRole('tab', { name: 'Категории' }).click();

// ── Курс НБУ и Монобанка (ответы подменены — тест не зависит от сети и реального курса) ──
await go('settings');
const json = body => r => r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
await p.route('https://bank.gov.ua/**', json([
  { r030: 840, cc: 'USD', rate: 41.2345, exchangedate: '11.12.2026' },
  { r030: 978, cc: 'EUR', rate: 44.5678, exchangedate: '11.12.2026' }
]));
await p.route('https://api.monobank.ua/**', json([
  { currencyCodeA: 840, currencyCodeB: 980, date: 1796898606, rateBuy: 41.1, rateSell: 41.5 },
  { currencyCodeA: 978, currencyCodeB: 980, date: 1796898606, rateBuy: 44.2, rateSell: 44.9 },
  { currencyCodeA: 978, currencyCodeB: 840, date: 1796898606, rateBuy: 1.07, rateSell: 1.08 }
]));
const rateVals = () => p.locator('.rate input').evaluateAll(els => els.map(e => e.value).join(' / '));
const openRates = () => p.locator('#rates').getByRole('button', { name: 'Обновить курс' }).click();
const applyRates = async () => { await p.locator('.nbu-preview').getByRole('button', { name: 'Применить' }).click(); await p.waitForTimeout(300); };

await openRates();
await p.locator('.nbu-row').first().waitFor();
expect('Курс: предпросмотр НБУ — строк', await p.locator('.nbu-row').count(), 3);
expect('Курс: до применения не меняется', num(await p.locator('.nbu-old').first().innerText()), 45);
await applyRates();
same('НБУ: USD/EUR/USDT применены', await rateVals(), '41.23 / 44.57 / 41.23');
same('НБУ: подпись источника', await p.locator('.rates-src').innerText(), 'Официальный курс НБУ на 11 декабря');

await openRates();
await p.locator('.nbu-preview').getByRole('tab', { name: 'Монобанк' }).click();
await p.locator('.nbu-row').first().waitFor();
same('Монобанк: по умолчанию покупка', (await p.locator('.nbu-new').evaluateAll(e => e.map(x => x.textContent))).join(' '), '41,1 ₴ 44,2 ₴ 41,1 ₴');
await p.locator('.nbu-preview').getByRole('tab', { name: 'Продажа' }).click();
await applyRates();
same('Монобанк продажа применена', await rateVals(), '41.5 / 44.9 / 41.5');
same('Монобанк: подпись источника', (await p.locator('.rates-src').innerText()).startsWith('Курс Монобанка (продажа)'), true);
await openRates();
same('Повторное открытие помнит Монобанк + продажа',
  [await p.locator('.nbu-preview [role=tab][aria-selected=true]').evaluateAll(e => e.map(x => x.textContent.trim()).join('+'))].join(), 'Монобанк+Продажа');
await p.locator('.nbu-preview').getByRole('tab', { name: 'Средний' }).click();
await applyRates();
same('Монобанк средний', await rateVals(), '41.3 / 44.55 / 41.3');

await p.locator('.rate input').first().fill('42');
await p.locator('.rate input').first().blur();
await p.waitForTimeout(300);
expect('Ручная правка убирает подпись источника', await p.locator('.rates-src').count(), 0);

await p.unroute('https://bank.gov.ua/**');
await p.route('https://bank.gov.ua/**', r => r.abort());
await p.reload(); await p.waitForSelector('#rates');
await openRates();
await p.locator('.nbu-preview').getByRole('tab', { name: 'НБУ' }).click();
same('НБУ без связи: понятное сообщение', await p.locator('.nbu-preview .sync-error').innerText(), 'Не удалось получить курс НБУ — проверьте интернет');
await p.unroute('https://api.monobank.ua/**');
await p.route('https://api.monobank.ua/**', r => r.fulfill({ status: 429, headers: { 'access-control-allow-origin': '*' }, body: '{"errorDescription":"Too many requests"}' }));
await p.locator('.nbu-preview').getByRole('tab', { name: 'Монобанк' }).click();
same('Монобанк 429: понятное сообщение', await p.locator('.nbu-preview .sync-error', { hasText: 'раз в несколько минут' }).waitFor({ timeout: 5000 }).then(() => true, () => false), true);
await p.unroute('https://bank.gov.ua/**');
await p.unroute('https://api.monobank.ua/**');

// ── Первый запуск с чистого листа: уточнение балансов ──
await fresh();
await p.getByText('Начать с чистого листа').click();
await p.waitForSelector('.hero');
expect('Чистый лист: карточка «Уточните балансы»', await p.locator('.balance-setup').count(), 1);
expect('  в ней все счета', await p.locator('.bs-row').count(), 2);
await patchSettings({ backup: { remindAfter: Date.now() - 1000 } });
await p.reload(); await p.waitForSelector('.balance-setup');
expect('Новичку: пока уточняет балансы, о копии не напоминаем', await p.locator('.backup-nudge').count(), 0);
await p.locator('.bs-row').first().getByRole('button', { name: 'Ввести' }).click();
await p.locator('.sheet .amount-input input').fill('12500');
await p.locator('.sheet').getByRole('button', { name: 'Сохранить' }).click();
await p.waitForTimeout(400);
expect('Введённый баланс попал в «На счетах»', await stat(0), 12500);
expect('Счёт отмечен уточнённым', await p.locator('.bs-row.is-done').count(), 1);
same('Прогресс', await p.locator('.bs-progress').innerText(), '1 из 2');
await p.locator('.bs-row').nth(1).getByRole('button', { name: /верный/ }).click();
await p.waitForTimeout(400);
expect('Все уточнены → карточка исчезла', await p.locator('.balance-setup').count(), 0);
same('  и сообщение', (await p.locator('.toast').innerText()).includes('Балансы уточнены'), true);
await p.reload(); await p.waitForSelector('.hero');
expect('После перезагрузки не возвращается', await p.locator('.balance-setup').count(), 0);
await fresh();
await p.getByText('Начать с чистого листа').click();
await p.waitForSelector('.balance-setup');
await p.locator('.balance-setup').getByRole('button', { name: 'Позже' }).click();
await p.waitForTimeout(300);
expect('«Позже» скрывает подсказку', await p.locator('.balance-setup').count(), 0);

// ── Прогноз «хватит ли до конца периода» ──
{
  await fresh();
  await p.getByText('Посмотреть на примере').click();
  await p.waitForSelector('.hero');
  expect('Прогноз на «Обзоре»', await p.locator('.forecast').count(), 1);
  const free = await hero();
  await p.locator('.forecast').getByRole('button', { name: 'Подробнее' }).click();
  await p.locator('.sheet .fe-calc').waitFor();
  const vals = (await p.locator('.sheet .fe-val').allInnerTexts()).map(num);
  expect('Прогноз: на счетах = «На счетах»', vals[0], await stat(0));
  expect('Прогноз: итог = на счетах + доходы − платежи − траты вне плана', vals[4], vals[0] + vals[1] - vals[2] - vals[3]);
  expect('Прогноз: итог = «Свободно» − траты вне плана', vals[4], free - vals[3]);
  await p.keyboard.press('Escape');
  // логика на выдуманных сценариях (модуль доступен только в dev)
  if (/localhost:5173/.test(URL)) {
    const r = await p.evaluate(async () => {
      const { buildForecast } = await import('/src/lib/forecast.ts');
      const period = { id: 'p', name: 'x', start: '2030-01-01', end: '2030-01-31', createdAt: 0 };
      const item = (kind, title, amount, dueDate) => ({ item: { id: title, kind, title, dueDate, status: 'planned' }, remainingBase: amount });
      const S = (cashNow, items) => ({ period, isCurrent: true, cashNow, items });
      const tx = (date, amount, planItemId) => ({ id: date + amount, kind: 'expense', date, amount, baseAmount: amount, planItemId });
      const ref = '2030-01-10';
      const ok = buildForecast(S(10000, []), { transactions: [tx('2030-01-08', 900), tx('2030-01-09', 500, 'plan')] }, ref);
      const gap = buildForecast(S(1000, [item('expense', 'Аренда', 5000, '2030-01-12'), item('income', 'Зарплата', 10000, '2030-01-20')]), { transactions: [] }, ref);
      const short = buildForecast(S(1000, []), { transactions: [tx('2030-01-08', 900)] }, ref);
      const assumed = buildForecast(S(0, [item('expense', 'Долг', 100, '2030-01-02'), item('income', 'Бонус', 50), item('expense', 'Покупка', 30)]), { transactions: [] }, ref);
      const today = buildForecast(S(10000, []), { transactions: [tx('2030-01-08', 600), tx('2030-01-10', 200)] }, ref);
      return {
        ok: [ok.verdict, Math.round(ok.rate), ok.points.length, Math.round(ok.endBalance), Math.round(ok.safePerDay)].join(' '),
        gap: [gap.verdict, gap.min.date, gap.min.balance, gap.endBalance, gap.firstNegative?.date, gap.safePerDay, gap.nextIncome?.title].join(' '),
        short: [short.verdict, short.firstNegative?.date].join(' '),
        assumed: assumed.events.map(e => `${e.title}:${e.date}:${e.assumed}`).join(' '),
        today: [Math.round(today.rate), Math.round(today.points[0].balance)].join(' ')
      };
    });
    same('Прогноз: хватит (300 ₴/день × 22 дня из 10 000; плановые траты не в среднем)', r.ok, 'ok 300 22 3400 455');
    same('Прогноз: кассовый разрыв до зарплаты', r.gap, 'gap 2030-01-12 -4000 6000 2030-01-12 0 Зарплата');
    same('Прогноз: не хватит — минус с 13-го', r.short, 'short 2030-01-13');
    same('Прогноз: просроченное — сегодня, доход без срока — в конце, платёж без срока — сегодня', r.assumed, 'Долг:2030-01-10:overdue Покупка:2030-01-10:undated Бонус:2030-01-31:undated');
    same('Прогноз: сегодня уже потраченное не считается дважды', r.today, '267 9933');
  }
}

// ── «Свободно прямо сейчас» и динамика баланса ──
{
  await fresh();
  await p.getByText('Посмотреть на примере').click();
  await p.waitForSelector('.hero');
  expect('«Свободно прямо сейчас» в главном блоке', await p.locator('.hero-now').count(), 1);
  const cashAll = await stat(0);
  const nowVal = num(await p.locator('.hn-value').innerText());
  await p.locator('.hero-now').click();
  await p.locator('.sheet .fe-calc').waitFor();
  const rows = (await p.locator('.sheet .fe-row').allInnerTexts()).map(t => t.split('\n').filter(Boolean));
  const val = label => { const r = rows.find(x => x.some(c => c.startsWith(label))); return r ? num(r[r.length - 1]) : 0; };
  expect('Сейчас: на картах = все счета − накопления', val('На картах'), cashAll - val('Не трогаем'));
  expect('Сейчас: итог = на картах − цели − платежи', val('Можно потратить'), val('На картах') - val('Отложено на цели') - val('Держим на платежи'));
  expect('Сейчас: число в главном блоке = расчёту', nowVal, val('Можно потратить'));
  expect('Сейчас: отметки на цели вычтены (6 000)', val('Отложено на цели'), 6000);
  await p.keyboard.press('Escape');
  await go('accounts');
  expect('Динамика: карточка на «Счетах»', await p.locator('.trend').count(), 1);
  const legend = (await p.locator('.tl-value').allInnerTexts()).map(num);
  expect('Динамика: «Всего» сейчас = всего на счетах', legend[0], num(await p.locator('.tc-value').innerText()));
  expect('Динамика: накопления = счёт «Накопления»', legend[1], 25000);
  await p.locator('.trend').getByRole('tab', { name: 'Всё' }).click();
  expect('Динамика «Всё»: месяцы с начала истории', await p.locator('.tm-row:not(.tm-head)').count(), 4);
  const months = (await p.locator('.tm-row:not(.tm-head)').allInnerTexts()).map(t => t.split('\n').filter(x => x && x !== 'сейчас'));
  expect('Динамика: конец месяца − изменение = конец прошлого', num(months[0][1]) - num(months[0][2]), num(months[1][1]));
  if (/localhost:5173/.test(URL)) {
    const r = await p.evaluate(async () => {
      const { availableNow } = await import('/src/lib/available.ts');
      const { balanceHistory } = await import('/src/lib/balanceHistory.ts');
      const settings = { rates: { UAH: 1, USD: 40, EUR: 44, USDT: 40 } };
      const period = { id: 'p', name: 'x', start: '2030-01-01', end: '2030-01-31', createdAt: 0 };
      const acc = (id, kind, initialBalance, currency = 'UAH') => ({ id, name: id, kind, currency, initialBalance, archived: false, order: 0, color: '', createdAt: 0 });
      const v = (kind, title, amt, dueDate) => ({ item: { id: title, kind, title, dueDate, status: 'planned' }, remainingBase: amt });
      const S = items => ({ period, isCurrent: true, items });
      const D = (goals = []) => ({ settings, accounts: [acc('card', 'card', 10000), acc('save', 'savings', 5000)], transactions: [], goals });
      const ref = '2030-01-10';
      const a = availableNow(S([v('expense', 'Аренда', 3000, '2030-01-12'), v('income', 'Зарплата', 20000, '2030-01-15'), v('expense', 'Отпуск', 8000, '2030-01-20')]), D(), ref);
      const b = availableNow(S([v('expense', 'Аренда', 12000, '2030-01-12'), v('income', 'Зарплата', 20000, '2030-01-15')]), D(), ref);
      const c = availableNow(S([v('expense', 'Долг', 500, '2030-01-02')]), D([{ id: 'g', name: 'g', icon: 'x', color: '', target: 100, currency: 'USD', saved: 25, order: 0, createdAt: 0 }]), ref);
      const d = availableNow(S([v('expense', 'А', 1000, '2030-01-12'), v('income', 'Б', 600, '2030-01-12'), v('expense', 'В', 500, '2030-01-20')]), D(), ref);
      const hist = balanceHistory({ settings, accounts: [acc('card', 'card', 1000), acc('save', 'savings', 0), acc('usd', 'card', 10, 'USD')], transactions: [
        { id: 1, date: '2030-01-02', kind: 'income', amount: 500, accountId: 'card' },
        { id: 2, date: '2030-01-03', kind: 'transfer', amount: 200, toAmount: 200, accountId: 'card', toAccountId: 'save' },
        { id: 3, date: '2030-02-01', kind: 'expense', amount: 100, accountId: 'card' }
      ] }, '2030-01-01', '2030-02-02');
      return {
        a: [a.spendable, a.savings, a.mustPay, a.until, a.available, a.nextIncome?.title, a.payments.length].join(' '),
        b: [b.available, b.until].join(' '),
        c: [c.reserved, c.mustPay, c.until, c.available].join(' '),
        d: [d.mustPay, d.until, d.available].join(' '),
        h: [hist.points.length, hist.points[0].total, hist.points[2].total, hist.points[2].savings, hist.points.at(-1).total, hist.months.map(m => `${m.month}:${m.total}/${m.dTotal}/${m.dSavings}`).join(',')].join(' ')
      };
    });
    same('Сейчас: платёж до зарплаты держим, доход — только в день прихода', r.a, '10000 5000 3000 2030-01-12 7000 Зарплата 1');
    same('Сейчас: не хватает до зарплаты — минус', r.b, '-2000 2030-01-12');
    same('Сейчас: просроченное — сегодня, цель в $ вычтена', r.c, '1000 500 2030-01-10 8500');
    same('Сейчас: доход в тот же день зачитывается', r.d, '900 2030-01-20 9100');
    same('Динамика: доход, перевод в накопления, валюта по курсу, итоги месяцев', r.h, '33 1400 1900 200 1800 2030-01:1900/500/200,2030-02:1800/-100/0');
  }
}

// ── Сравнение периодов: план и факт по месяцам ──
{
  await fresh();
  await p.getByText('Посмотреть на примере').click();
  await p.waitForSelector('.hero');
  const free0 = await hero();
  await go('plan');
  await p.getByRole('button', { name: 'По месяцам' }).click();
  await p.locator('.compare').waitFor();
  expect('Демо: 4 периода на графике (3 прошлых + текущий)', await p.locator('.cmp-col').count(), 4);
  same('Выбран текущий период', (await p.locator('.cmp-detail-head').innerText()).includes('идёт'), true);
  await p.locator('.cmp-col').nth(1).click();
  const det = (await p.locator('.cmp-detail .cmp-tr:not(.cmp-th)').allInnerTexts()).map(t => t.split('\n'));
  const lastNum = r => num(r[r.length - 1]);
  expect('Всего потрачено = по плану + вне плана', lastNum(det[3]), lastNum(det[1]) + lastNum(det[2]));
  expect('Итог = доходы − всего потрачено', lastNum(det[4]), lastNum(det[0]) - lastNum(det[3]));
  const catFacts = (await p.locator('.cmp-cats .cmp-tr:not(.cmp-th)').allInnerTexts()).map(t => num(t.split('\n')[2]));
  expect('Категории в сумме = всего потрачено', catFacts.reduce((a, b) => a + b, 0), lastNum(det[3]));
  same('Изменение к прошлому периоду показано', await p.locator('.cmp-cats .cmp-delta').count() > 0, true);
  for (const row of (await p.locator('.cmp-periods .cmp-row-btn').allInnerTexts()).map(t => t.split('\n').filter(x => x !== 'идёт'))) {
    expect(`«Все периоды» ${row[0]}: итог = доходы − расходы`, num(row[3]), num(row[1]) - num(row[2]));
  }
  await p.locator('.cmp-periods .cmp-row-btn').last().click();
  same('Строка таблицы выбирает период', await p.locator('.cmp-col').first().getAttribute('aria-pressed'), 'true');
  await p.locator('.sheet').getByRole('tab', { name: 'Итог' }).click();
  expect('«Итог»: столбик на каждый период', await p.locator('.cmp-net').count(), 4);
  await p.keyboard.press('Escape');
  await go('overview');
  expect('История не изменила «Свободно» текущего периода', await hero(), free0);
  if (/localhost:5173/.test(URL)) {
    const r = await p.evaluate(async () => {
      const { periodStats, periodShort, categoryRows } = await import('/src/lib/compare.ts');
      const P = (id, start, end) => ({ id, name: id, start, end, createdAt: 0 });
      const p1 = P('p1', '2030-01-01', '2030-01-31'), p2 = P('p2', '2030-02-01', '2030-02-28');
      const it = (id, periodId, kind, amount, status = 'done', categoryId = 'c1') => ({ id, periodId, kind, title: id, amount, currency: 'UAH', status, categoryId, recurring: false, order: 0, createdAt: 0 });
      const tx = (date, kind, amount, planItemId, categoryId = 'c1') => ({ id: date + amount, date, kind, amount, currency: 'UAH', baseAmount: amount, accountId: 'a', planItemId, categoryId, createdAt: 0 });
      const data = {
        settings: { rates: { UAH: 1, USD: 40, EUR: 44, USDT: 40 } },
        periods: [p1, p2],
        categories: [{ id: 'c1', name: 'Дом', kind: 'expense' }, { id: 'c2', name: 'Еда', kind: 'expense' }],
        planItems: [it('rent', 'p1', 'expense', 1000), it('sal', 'p1', 'income', 5000), it('gym', 'p1', 'expense', 300, 'skipped'), it('rent2', 'p2', 'expense', 1000, 'planned')],
        transactions: [tx('2030-01-03', 'expense', 1100, 'rent'), tx('2030-01-05', 'income', 4800, 'sal'), tx('2030-01-10', 'expense', 700, undefined, 'c2'), tx('2030-02-02', 'expense', 350, undefined, 'c2')]
      };
      const s = periodStats(p1, data, '2030-02-10');
      const s2 = periodStats(p2, data, '2030-02-10');
      const cats = categoryRows(p2, p1, data).map(c => `${c.categoryId}:${c.plan}/${c.fact}/${c.prev}`).join(' ');
      return {
        s: [s.planIncome, s.factIncome, s.planExpense, s.paidPlanned, s.unplanned, s.factExpense, s.net, s.ongoing].join(' '),
        s2: [s2.ongoing, s2.elapsed.toFixed(2)].join(' '),
        cats,
        short: [periodShort(p1), periodShort(p2, p1.start), periodShort(P('x', '2030-03-05', '2030-04-04'), p2.start), periodShort(P('y', '2031-01-01', '2031-01-15'), '2030-12-01')].join(' | ')
      };
    });
    same('Сравнение: план без пропущенных, факт = по плану + вне плана', r.s, '5000 4800 1000 1100 700 1800 3000 false');
    same('Сравнение: текущий период идёт, прошло 10 из 28 дней', r.s2, 'true 0.36');
    same('Сравнение: категории — план, факт, прошлый период', r.cats, 'c1:1000/0/1100 c2:0/350/700');
    same('Подписи периодов', r.short, 'янв ’30 | фев | 5 мар – 4 апр | 1–15 янв ’31');
  }
}

// ── Экспорт в CSV / Google Таблицы ──
{
  await fresh();
  await p.getByText('Посмотреть на примере').click();
  await p.waitForSelector('.hero');
  await go('settings');
  await p.getByRole('button', { name: /Экспорт в CSV/ }).click();
  await p.locator('.export-preview').waitFor();
  await p.locator('.sheet').getByRole('tab', { name: '1234,50 · Excel' }).click();
  const csvOf = async () => {
    const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('.sheet-foot').getByRole('button', { name: 'Скачать CSV' }).click()]);
    return { name: dl.suggestedFilename(), text: await (await import('node:fs/promises')).readFile(await dl.path(), 'utf8') };
  };
  const ops = await csvOf();
  same('CSV: BOM для Excel', ops.text.charCodeAt(0), 0xfeff);
  const lines = ops.text.slice(1).split('\r\n');
  same('CSV: заголовок операций через «;»', lines[0], 'Дата;Тип;Сумма;Валюта;Сумма, ₴;Счёт;На счёт;Зачислено;Категория;Статья плана;Комментарий');
  const txCount = await p.evaluate(() => new Promise(res => {
    const q = indexedDB.open('kopilka');
    q.onsuccess = () => {
      const tr = q.result.transaction(['transactions', 'periods', 'settings']);
      tr.objectStore('settings').get('main').onsuccess = e => {
        const pid = e.target.result.activePeriodId;
        tr.objectStore('periods').get(pid).onsuccess = e2 => {
          const per = e2.target.result;
          tr.objectStore('transactions').getAll().onsuccess = e3 => { res(e3.target.result.filter(t => t.date >= per.start && t.date <= per.end).length); q.result.close(); };
        };
      };
    };
  }));
  expect('CSV: все операции периода', lines.length - 1, txCount);
  same('CSV: имя файла без личных данных', /^kopilka-operations-\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.csv$/.test(ops.name), true);
  const expRows = lines.slice(1).map(l => l.split(';')).filter(c => c[1] === 'Расход');
  same('CSV: расходы со знаком минус', expRows.length > 0 && expRows.every(c => Number(c[4].replace(',', '.')) < 0), true);
  await p.locator('.sheet').getByRole('tab', { name: 'План' }).click();
  const planCsv = await csvOf();
  expect('CSV: план — все статьи периода', planCsv.text.slice(1).split('\r\n').length - 1, 14);
  await p.locator('.sheet').getByRole('tab', { name: 'Цели' }).click();
  same('Цели: без выбора периода', await p.locator('.sheet select').count(), 0);
  const goalsCsv = await csvOf();
  same('CSV: цель на счёте — % из баланса', goalsCsv.text.split('\r\n').find(l => l.startsWith('Отпуск в горах')).split(';')[5], '62');
  // копирование для Google Таблиц
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new globalThis.URL(URL).origin });
  await p.locator('.sheet').getByRole('tab', { name: 'Счета' }).click();
  await p.locator('.sheet-foot').getByRole('button', { name: 'Копировать' }).click();
  await p.waitForTimeout(200);
  const clip = await p.evaluate(() => navigator.clipboard.readText());
  same('Копирование: таблица через табуляцию', clip.split('\n')[0], 'Счёт\tТип\tВалюта\tБаланс\tБаланс, ₴\tВ архиве');
  same('  крипта в гривне', clip.split('\n').find(l => l.startsWith('Крипто')).split('\t')[4], '1800');
  await p.keyboard.press('Escape');
  if (/localhost:5173/.test(URL)) {
    const r = await p.evaluate(async () => {
      const { toCSV, toDelimited } = await import('/src/lib/export.ts');
      const t = { slug: 't', title: 't', headers: ['A', 'B'], rows: [['Кофе; с собой', 1234.5], ['Он сказал "да"', -3], ['=СУММ(A1)', null], ['строка\nдве', 0.1 + 0.2]] };
      return { semi: toCSV(t, { sep: ';', decimal: ',' }).slice(1), comma: toCSV(t, { sep: ',', decimal: '.' }).slice(1), tsv: toDelimited(t, { sep: '\t', decimal: ',' }) };
    });
    same('CSV «;»: экранирование и десятичная запятая', r.semi, 'A;B\r\n"Кофе; с собой";1234,5\r\n"Он сказал ""да""";-3\r\n\'=СУММ(A1);\r\n"строка\nдве";0,3');
    same('CSV «,»: десятичная точка', r.comma, 'A,B\r\nКофе; с собой,1234.5\r\n"Он сказал ""да""",-3\r\n\'=СУММ(A1),\r\n"строка\nдве",0.3');
    same('TSV для вставки: переносы внутри ячейки убраны', r.tsv, 'A\tB\nКофе; с собой\t1234,5\nОн сказал "да"\t-3\n\'=СУММ(A1)\t\nстрока две\t0,3');
  }
}

// ── Цели накопления ──
{
  await fresh();
  await p.getByText('Посмотреть на примере').click();
  await p.waitForSelector('.hero');
  const goalDb = id => readSettingsLike('goals', id);
  expect('Демо: цели на «Обзоре»', await p.locator('.goal-compact').count(), 3);
  same('Цель на счёте: % = баланс счёта / цель', await p.locator('.goal-compact', { hasText: 'Отпуск в горах' }).locator('.goal-pct').innerText(), '62%');
  await go('accounts');
  const laptop = p.locator('.goal', { hasText: 'Новый ноутбук' });
  same('Срок → «в месяц»: (45 000 − 6 000) / 8', (await laptop.locator('.goal-foot').innerText()).replace(/\s/g, '').includes('4875₴вмесяц'), true);
  // отложить вручную + отмена
  await laptop.getByRole('button', { name: 'Отложить' }).click();
  await p.locator('.sheet .input-affix input').fill('3000');
  await p.locator('.sheet-foot').getByRole('button', { name: 'Отложить' }).click();
  await p.waitForTimeout(300);
  expect('Отложено вручную: 6 000 + 3 000', (await goalDb('g_laptop')).saved, 9000);
  expect('«Свободно» от отметки не меняется', num(await p.locator('.tc-value').innerText()), 47890);
  await p.locator('.toast-undo').click();
  await p.waitForTimeout(300);
  expect('Отмена возвращает 6 000', (await goalDb('g_laptop')).saved, 6000);
  // снять больше, чем есть — ошибка
  await laptop.getByRole('button', { name: 'Отложить' }).click();
  await p.locator('.sheet').getByRole('tab', { name: 'Снять' }).click();
  await p.locator('.sheet .input-affix input').fill('20000');
  await p.locator('.sheet-foot').getByRole('button', { name: 'Снять' }).click();
  same('Снять больше, чем отложено — ошибка', (await p.locator('.sheet .form-error').innerText()).includes('только'), true);
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  // цель на счёте пополняется переводом
  await p.locator('.goal', { hasText: 'Отпуск в горах' }).getByRole('button', { name: 'Перевести' }).click();
  await p.locator('.sheet .amount-input input').fill('5000');
  await p.locator('.sheet-foot').getByRole('button', { name: 'Записать' }).click();
  await p.waitForTimeout(400);
  same('Перевод на счёт цели: 30 000 → 75%', await p.locator('.goal', { hasText: 'Отпуск в горах' }).locator('.goal-pct').innerText(), '75%');
  // новая цель со сроком
  await p.locator('.goals-card').getByRole('button', { name: 'Добавить' }).click();
  await p.getByLabel('Название цели').fill('Велосипед');
  await p.locator('.sheet .input-affix input').first().fill('20000');
  const d = new Date(); d.setDate(d.getDate() + 120);
  await p.locator('.sheet input[type=date]').fill(d.toISOString().slice(0, 10));
  await p.locator('.sheet .input-affix input').nth(1).fill('4000');
  same('Подсказка «в месяц» в форме', (await p.locator('.sheet .goal-preview').innerText()).includes('в месяц'), true);
  await p.locator('.sheet-foot').getByRole('button', { name: 'Добавить цель' }).click();
  await p.waitForTimeout(300);
  const bike = p.locator('.goal', { hasText: 'Велосипед' });
  same('Новая цель: 20%', await bike.locator('.goal-pct').innerText(), '20%');
  same('  и «в месяц» = 16 000 / 4', (await bike.locator('.goal-foot').innerText()).replace(/\s/g, '').includes('4000₴вмесяц'), true);
  // достигнутая цель
  await bike.getByRole('button', { name: 'Отложить' }).click();
  await p.locator('.sheet .chip', { hasText: 'до цели' }).click();
  await p.locator('.sheet-foot').getByRole('button', { name: 'Отложить' }).click();
  await p.waitForTimeout(300);
  same('Цель достигнута', (await bike.locator('.goal-foot').innerText()).includes('Цель достигнута'), true);
  // удалить счёт цели → цель на ручном счётчике с последним балансом
  await p.locator('.acc-main', { hasText: 'Накопления' }).click();
  await p.locator('.sheet-foot').getByRole('button', { name: 'Удалить' }).click();
  await p.locator('.sheet-foot').getByRole('button', { name: 'Удалить' }).click();
  await p.waitForTimeout(400);
  const trip = await goalDb('g_trip');
  same('Счёт удалён → цель на ручном счётчике', !trip.accountId && trip.saved === 30000, true);
  // копия: цели сохраняются и восстанавливаются
  await patchSettings({ backup: { remindAfter: Date.now() - 1000 } });
  await go('overview');
  const [gdl] = await Promise.all([p.waitForEvent('download'), p.locator('.backup-nudge').getByRole('button', { name: 'Скачать копию' }).click()]);
  const gpath = await gdl.path();
  const gfile = JSON.parse(await (await import('node:fs/promises')).readFile(gpath, 'utf8'));
  expect('Копия: цели в файле', gfile.goals?.length ?? 0, 4);
  await fresh();
  await p.locator('input[type=file]').setInputFiles(gpath);
  await p.waitForSelector('.hero');
  await go('accounts');
  expect('Копия: цели восстановлены', await p.locator('.goal').count(), 4);
}

// Личная резервная копия (только если лежит локально в private/)
const backup = existsSync('private') && readdirSync('private').find(f => f.endsWith('.json'));
if (backup) {
  await fresh();
  await p.locator('input[type=file]').setInputFiles(`private/${backup}`);
  await p.waitForSelector('.hero');
  const f = await hero();
  expect(`Восстановление ${backup}: свободно = формуле`, f, (await stat(0)) + (await stat(1)) - (await stat(2)));
  for (const tab of ['overview', 'plan', 'settings']) { await go(tab); same(`Копия: нет эмодзи на «${tab}»`, await emojiOnScreen(), ''); }
}

console.log(errors.length ? 'ОШИБКИ: ' + errors.join(' | ') : 'Ошибок в консоли нет');
await b.close();
process.exit(failed || errors.length ? 1 : 0);
