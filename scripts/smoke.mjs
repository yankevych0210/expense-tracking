// Сквозная проверка логики через UI на демо-данных.
// Запуск: npm run dev  (в другом окне), затем npm run test:smoke   (URL=... чтобы сменить адрес)
// Если есть private/*.json — дополнительно проверяет восстановление из резервной копии.
import { chromium } from 'playwright';
import { existsSync, readdirSync } from 'node:fs';
import { browserPath } from './browser.mjs';

const URL = process.env.URL ?? 'http://localhost:5173/';
const b = await chromium.launch({ executablePath: browserPath() });
const p = await b.newPage({ viewport: { width: 390, height: 844 }, locale: 'ru-RU' });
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
