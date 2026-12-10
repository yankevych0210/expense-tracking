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

  await writeAll({
    settings,
    accounts,
    categories,
    periods: [period],
    planItems,
    transactions,
    installments,
    goals: demoGoals()
  });
}

/** Выдуманные цели для демо: одна на счёте накоплений, две — отметками */
function demoGoals(): Goal[] {
  const g = (id: string, name: string, icon: string, color: string, target: number, currency: Goal['currency'], order: number, extra: Partial<Goal>): Goal => ({
    id, name, icon, color, target, currency, saved: 0, order, createdAt: Date.now() + order, ...extra
  });
  return [
    g('g_trip', 'Отпуск в горах', 'vacation', '#0ea5b7', 40000, 'UAH', 0, { accountId: 'a_save', deadline: addMonths(today(), 5) }),
    g('g_laptop', 'Новый ноутбук', 'freelance', '#6a4ce2', 45000, 'UAH', 1, { saved: 12000, deadline: addMonths(today(), 8) }),
    g('g_cushion', 'Подушка безопасности', 'savings', '#00b894', 3000, 'USD', 2, { saved: 900 })
  ];
}
