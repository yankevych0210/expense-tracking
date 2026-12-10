import { dataTables, db, deleteAllData, SCHEMA_VERSION } from './db';
import type { Account, Category, Goal, Installment, Kind, Period, PlanItem, Settings, Transaction } from './types';
import { addDays, addMonths, monthPeriod, today } from '../lib/dates';
import { uid } from '../lib/id';

/** Палитра для категорий и счетов. Первые 8 — проверенный категориальный порядок. */
export const SWATCHES = [
  '#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647',
  '#2d5a4c', '#0ea5b7', '#a16207', '#64748b'
];

const cat = (id: string, kind: Kind, name: string, icon: string, color: string, order: number): Category => ({
  id, kind, name, icon, color, order, archived: false
});

export function defaultCategories(): Category[] {
  return [
    cat('c_food', 'expense', 'Продукты и еда', 'groceries', '#008a17', 0),
    cat('c_cafe', 'expense', 'Кафе и досуг', 'cafe', '#f47230', 1),
    cat('c_util', 'expense', 'Коммуналка и связь', 'utilities', '#f2a600', 2),
    cat('c_loans', 'expense', 'Кредиты и рассрочки', 'card', '#ec4647', 3),
    cat('c_health', 'expense', 'Здоровье', 'health', '#00b894', 4),
    cat('c_pets', 'expense', 'Питомец', 'pet', '#a16207', 5),
    cat('c_car', 'expense', 'Авто и транспорт', 'car', '#64748b', 6),
    cat('c_beauty', 'expense', 'Красота и уход', 'beauty', '#ee7fac', 7),
    cat('c_home', 'expense', 'Дом и интерьер', 'furniture', '#6a4ce2', 8),
    cat('c_gifts', 'expense', 'Подарки и праздники', 'gift', '#257de0', 9),
    cat('c_travel', 'expense', 'Путешествия', 'travel', '#0ea5b7', 10),
    cat('c_other', 'expense', 'Другое', 'other', '#2d5a4c', 11),
    cat('i_salary', 'income', 'Зарплата', 'salary', '#008a17', 0),
    cat('i_side', 'income', 'Подработка', 'freelance', '#257de0', 1),
    cat('i_grant', 'income', 'Стипендия', 'education', '#6a4ce2', 2),
    cat('i_refund', 'income', 'Возвраты долгов', 'refund', '#f2a600', 3),
    cat('i_crypto', 'income', 'Крипто', 'crypto', '#f47230', 4),
    cat('i_other', 'income', 'Другое', 'plus', '#64748b', 5)
  ];
}

function baseSettings(activePeriodId: string, defaultAccountId: string): Settings {
  return {
    id: 'main',
    baseCurrency: 'UAH',
    rates: { UAH: 1, USD: 45, EUR: 48.5, USDT: 45 },
    theme: 'system',
    activePeriodId,
    defaultAccountId,
    onboarded: true,
    schemaVersion: SCHEMA_VERSION
  };
}

const acc = (id: string, name: string, kind: Account['kind'], currency: Account['currency'], color: string, order: number, initialBalance = 0): Account => ({
  id, name, kind, currency, color, order, initialBalance, archived: false, createdAt: Date.now() + order
});

async function writeAll(p: {
  settings: Settings;
  accounts: Account[];
  categories: Category[];
  periods: Period[];
  planItems?: PlanItem[];
  transactions?: Transaction[];
  installments?: Installment[];
  goals?: Goal[];
}) {
  await db.transaction('rw', dataTables(), async () => {
    await deleteAllData();
    await db.settings.put(p.settings);
    await db.accounts.bulkPut(p.accounts);
    await db.categories.bulkPut(p.categories);
    await db.periods.bulkPut(p.periods);
    if (p.planItems) await db.planItems.bulkPut(p.planItems);
    if (p.transactions) await db.transactions.bulkPut(p.transactions);
    if (p.installments) await db.installments.bulkPut(p.installments);
    if (p.goals) await db.goals.bulkPut(p.goals);
  });
}

/** Чистый старт: категории, два счёта, текущий месяц */
export async function seedEmpty() {
  const m = monthPeriod(today());
  const period: Period = { id: uid('p_'), ...m, createdAt: Date.now() };
  const accounts = [acc('a_main', 'Основная карта', 'card', 'UAH', '#2d5a4c', 0), acc('a_cash', 'Наличные', 'cash', 'UAH', '#a16207', 1)];
  await writeAll({
    settings: { ...baseSettings(period.id, 'a_main'), balanceSetup: { done: [] } },
    accounts,
    categories: defaultCategories(),
    periods: [period]
  });
}

/**
 * Демо-данные с выдуманными суммами — чтобы посмотреть приложение в деле.
 * Период — текущий месяц, сроки считаются от его начала.
 * Личные данные сюда не кладём: их переносят через резервную копию (JSON).
 */
export async function seedDemo() {
  const m = monthPeriod(today());
  const pid = uid('p_');
  const period: Period = { id: pid, ...m, createdAt: Date.now() };
  const day = (n: number) => {
    const d = addDays(m.start, n - 1);
    return d > m.end ? m.end : d;
  };

  const accounts = [
    acc('a_main', 'Основная карта', 'card', 'UAH', '#2d5a4c', 0),
    acc('a_credit', 'Кредитная карта', 'card', 'UAH', '#ec4647', 1),
    acc('a_save', 'Накопления', 'savings', 'UAH', '#257de0', 2, 25000),
    acc('a_cash', 'Наличные', 'cash', 'UAH', '#a16207', 3, 1200),
    acc('a_crypto', 'Крипто-кошелёк', 'crypto', 'USDT', '#f2a600', 4, 40)
  ];

  const installments: Installment[] = [
    { id: 'in_phone', title: 'Телефон в рассрочку', accountId: 'a_credit', categoryId: 'c_loans', payment: 1650, paymentsTotal: 10, paymentsDone: 4, dayOfMonth: 10, active: true, createdAt: Date.now() }
  ];

  let order = 0;
  const now = Date.now();
  const item = (kind: Kind, title: string, amount: number, categoryId: string, dueDate: string | undefined, extra: Partial<PlanItem> = {}): PlanItem => ({
    id: uid('pi_'), periodId: pid, kind, title, amount, currency: 'UAH', categoryId, dueDate,
    recurring: false, status: 'planned', order: order++, createdAt: now + order, ...extra
  });

  const salary = item('income', 'Зарплата', 1500, 'i_salary', day(5), {
    currency: 'USD', taxPercent: 5, recurring: true, status: 'partial', accountId: 'a_main', note: 'Приходит двумя частями'
  });

  const planItems: PlanItem[] = [
    salary,
    item('income', 'Фриланс-проект', 8000, 'i_side', day(20)),
    item('income', 'Вернёт долг друг', 1500, 'i_refund', undefined),
    item('expense', 'Аренда квартиры', 15000, 'c_home', day(3), { recurring: true, status: 'done' }),
    item('expense', 'Коммунальные услуги', 2600, 'c_util', day(10), { recurring: true }),
    item('expense', 'Интернет и мобильная связь', 550, 'c_util', day(10), { recurring: true }),
    item('expense', 'Телефон в рассрочку · платёж 5/10', 1650, 'c_loans', day(10), { installmentId: 'in_phone', accountId: 'a_credit' }),
    item('expense', 'Спортзал', 900, 'c_health', day(12), { recurring: true }),
    item('expense', 'Подписки (музыка, облако)', 450, 'c_other', day(15), { recurring: true }),
    item('expense', 'Корм и витамины для кота', 1100, 'c_pets', day(8)),
    item('expense', 'Стрижка', 600, 'c_beauty', day(18)),
    item('expense', 'Подарок маме', 2500, 'c_gifts', day(24)),
    item('expense', 'Новые кроссовки', 3800, 'c_other', undefined),
    item('expense', 'Отложить на отпуск', 5000, 'c_travel', day(25), { recurring: true })
  ];
  const rent = planItems[3];

  const tx = (date: string, kind: 'income' | 'expense', amount: number, accountId: string, categoryId: string, extra: Partial<Transaction> = {}): Transaction => ({
    id: uid('t_'), date, kind, amount, currency: 'UAH', baseAmount: amount, accountId, categoryId, createdAt: now + Math.random() * 1000, ...extra
  });
  const t = today();
  const past = (n: number) => {
    const d = day(n);
    return d > t ? t : d;
  };
  const transactions: Transaction[] = [
    tx(past(5), 'income', 38000, 'a_main', 'i_salary', { planItemId: salary.id, note: 'Зарплата, первая часть' }),
    tx(past(3), 'expense', 15000, 'a_main', 'c_home', { planItemId: rent.id }),
    tx(past(4), 'expense', 1240, 'a_main', 'c_food', { note: 'Продукты на неделю' }),
    tx(past(6), 'expense', 185, 'a_main', 'c_cafe', { note: 'Кофе с коллегами' }),
    tx(past(7), 'expense', 420, 'a_cash', 'c_food', { note: 'Рынок' }),
    tx(past(8), 'expense', 760, 'a_main', 'c_car', { note: 'Такси' }),
    tx(past(2), 'expense', 420, 'a_cash', 'c_food', { note: 'Рынок' }),
    tx(past(1), 'expense', 85, 'a_main', 'c_cafe', { note: 'Кофе' })
  ];

  const categories = defaultCategories().map(c =>
    c.id === 'c_food' ? { ...c, limit: 9000 } : c.id === 'c_cafe' ? { ...c, limit: 2500 } : c
  );

  const settings: Settings = {
    ...baseSettings(pid, 'a_main'),
    quickTemplates: [
      { id: 'q_coffee', kind: 'expense', title: 'Кофе', amount: 85, categoryId: 'c_cafe' },
      { id: 'q_lunch', kind: 'expense', title: 'Обед', amount: 240, categoryId: 'c_cafe' },
      { id: 'q_bus', kind: 'expense', title: 'Проезд', amount: 30, categoryId: 'c_car' }
    ]
  };

  // Три прошлых месяца — чтобы было что сравнивать. Балансы счетов от этого не меняются:
  // стартовый баланс сдвигаем на итог прошлых операций.
  const history = demoHistory();
  // в этом месяце после зарплаты — крупный перевод в накопления (на начало месяца деньги на карте были)
  history.transactions.push({ id: uid('t_'), date: past(6), kind: 'transfer', amount: 17000, currency: 'UAH', baseAmount: 17000, accountId: 'a_main', toAccountId: 'a_save', note: 'В копилку', createdAt: now + 50 });
  const shifted = accounts.map(a => {
    const net = history.transactions.reduce((s, x) => {
      if (x.kind === 'transfer') return s + (x.accountId === a.id ? -x.amount : 0) + (x.toAccountId === a.id ? (x.toAmount ?? x.amount) : 0);
      return s + (x.accountId !== a.id ? 0 : x.kind === 'income' ? x.amount : -x.amount);
    }, 0);
    return { ...a, initialBalance: a.initialBalance - net };
  });

  await writeAll({
    settings,
    accounts: shifted,
    categories,
    periods: [...history.periods, period],
    planItems: [...history.planItems, ...planItems],
    transactions: [...history.transactions, ...transactions],
    installments,
    goals: demoGoals()
  });
}

/** Выдуманная история за три прошлых месяца: всё оплачено, суммы немного гуляют */
function demoHistory() {
  const periods: Period[] = [];
  const planItems: PlanItem[] = [];
  const transactions: Transaction[] = [];
  const now = Date.now();
  // по месяцам: k = 3 (самый ранний) … 1 (прошлый)
  const v = {
    util: [3100, 2850, 2400],
    food: [9800, 11200, 8700],
    cafe: [2300, 3400, 1900],
    taxi: [900, 1500, 700]
  };
  [3, 2, 1].forEach((k, idx) => {
    const m = monthPeriod(addMonths(today(), -k));
    const pid = uid('p_');
    periods.push({ id: pid, ...m, createdAt: now - k * 1e9 });
    const day = (n: number) => {
      const d = addDays(m.start, n - 1);
      return d > m.end ? m.end : d;
    };
    let order = 0;
    const add = (kind: Kind, title: string, amount: number, categoryId: string, due: number, opts: { fact?: number; skip?: boolean; extra?: Partial<PlanItem> } = {}) => {
      const it: PlanItem = {
        id: uid('pi_'), periodId: pid, kind, title, amount, currency: 'UAH', categoryId, dueDate: day(due), recurring: true,
        status: opts.skip ? 'skipped' : 'done', order: order++, createdAt: now - k * 1e9 + order, ...opts.extra
      };
      planItems.push(it);
      if (!opts.skip) {
        const amt = opts.fact ?? planNetBase(it);
        transactions.push({ id: uid('t_'), date: day(due), kind, amount: amt, currency: 'UAH', baseAmount: amt, accountId: kind === 'expense' && it.accountId ? it.accountId : 'a_main', categoryId, planItemId: it.id, createdAt: now - k * 1e9 + order });
      }
    };
    // до декабря зарплата была меньше — 1000 $
    add('income', 'Зарплата', 1000, 'i_salary', 5, { extra: { currency: 'USD', taxPercent: 5, accountId: 'a_main' } });
    add('income', 'Фриланс-проект', 8000, 'i_side', 20, { skip: k !== 2, fact: k === 2 ? 6500 : undefined, extra: { recurring: false } });
    add('expense', 'Аренда квартиры', 15000, 'c_home', 6);
    add('expense', 'Коммунальные услуги', 2600, 'c_util', 10, { fact: v.util[idx] });
    add('expense', 'Интернет и мобильная связь', 550, 'c_util', 10);
    add('expense', `Телефон в рассрочку · платёж ${5 - k}/10`, 1650, 'c_loans', 10, { extra: { installmentId: 'in_phone', accountId: 'a_credit', recurring: false } });
    add('expense', 'Спортзал', 900, 'c_health', 12);
    add('expense', 'Подписки (музыка, облако)', 450, 'c_other', 15);
    add('expense', 'Отложить на отпуск', 5000, 'c_travel', 25, { skip: k === 1 });
    const free = (n: number, amount: number, categoryId: string, note: string, accountId = 'a_main') =>
      transactions.push({ id: uid('t_'), date: day(n), kind: 'expense', amount, currency: 'UAH', baseAmount: amount, accountId, categoryId, note, createdAt: now - k * 1e9 + n });
    [4, 11, 18, 26].forEach((n, i) => free(n, Math.round(v.food[idx] / 4) + i * 10, 'c_food', 'Продукты на неделю'));
    [7, 16, 23].forEach(n => free(n, Math.round(v.cafe[idx] / 3), 'c_cafe', 'Кафе'));
    [9, 21].forEach(n => free(n, Math.round(v.taxi[idx] / 2), 'c_car', 'Такси'));
    if (k === 3) free(13, 6000, 'c_other', 'Ремонт ноутбука');
    if (k === 2) free(14, 4200, 'c_other', 'Зимняя куртка');
    if (k === 2) free(22, 7000, 'c_travel', 'Поездка во Львов');
    // после зарплаты — перевод в накопления
    transactions.push({ id: uid('t_'), date: day(6), kind: 'transfer', amount: 2000 + idx * 500, currency: 'UAH', baseAmount: 2000 + idx * 500, accountId: 'a_main', toAccountId: 'a_save', note: 'В копилку', createdAt: now - k * 1e9 + 6 });
    if (k === 1) free(19, 1800, 'c_pets', 'Ветеринар', 'a_cash');
  });
  return { periods, planItems, transactions };
}

/** План статьи в гривне по курсу демо (1 USD = 45 ₴), после налога */
function planNetBase(i: PlanItem) {
  const net = i.amount * (1 - (i.taxPercent ?? 0) / 100);
  return Math.round(i.currency === 'USD' ? net * 45 : net);
}

/** Выдуманные цели для демо: одна на счёте накоплений, две — отметками */
function demoGoals(): Goal[] {
  const g = (id: string, name: string, icon: string, color: string, target: number, currency: Goal['currency'], order: number, extra: Partial<Goal>): Goal => ({
    id, name, icon, color, target, currency, saved: 0, order, createdAt: Date.now() + order, ...extra
  });
  return [
    g('g_trip', 'Отпуск в горах', 'vacation', '#0ea5b7', 40000, 'UAH', 0, { accountId: 'a_save', deadline: addMonths(today(), 5) }),
    g('g_laptop', 'Новый ноутбук', 'freelance', '#6a4ce2', 45000, 'UAH', 1, { saved: 6000, deadline: addMonths(today(), 8) }),
    g('g_cushion', 'Подушка безопасности', 'savings', '#00b894', 3000, 'USD', 2, { saved: 0 })
  ];
}
