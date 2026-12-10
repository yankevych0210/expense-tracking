import type { Account, Category, Goal, Installment, Period, PlanItem, Settings, Transaction } from '../db/types';
import { daysBetween, today } from './dates';
import { fromBase, planNet, toBase } from './money';

export interface AppData {
  settings: Settings;
  accounts: Account[];
  categories: Category[];
  periods: Period[];
  planItems: PlanItem[];
  transactions: Transaction[];
  installments: Installment[];
  goals: Goal[];
}

/** Баланс счёта в его валюте */
export function accountBalance(acc: Account, txs: Transaction[]) {
  let b = acc.initialBalance;
  for (const t of txs) {
    if (t.kind === 'income' && t.accountId === acc.id) b += t.amount;
    else if (t.kind === 'expense' && t.accountId === acc.id) b -= t.amount;
    else if (t.kind === 'transfer') {
      if (t.accountId === acc.id) b -= t.amount;
      if (t.toAccountId === acc.id) b += t.toAmount ?? t.amount;
    }
  }
  return b;
}

export function totalCash(data: AppData) {
  return data.accounts
    .filter(a => !a.archived)
    .reduce((s, a) => s + toBase(accountBalance(a, data.transactions), a.currency, data.settings.rates), 0);
}

export interface PlanItemView {
  item: PlanItem;
  /** План после налога, в гривне */
  plannedBase: number;
  /** Сколько уже оплачено/получено, в гривне */
  factBase: number;
  /** Сколько осталось, в гривне (0 для done/skipped) */
  remainingBase: number;
  /** 0..1 */
  progress: number;
  overdue: boolean;
  txs: Transaction[];
}

export function viewPlanItem(item: PlanItem, txByPlan: Map<string, Transaction[]>, rates: Settings['rates']): PlanItemView {
  const txs = txByPlan.get(item.id) ?? [];
  const plannedBase = toBase(planNet(item), item.currency, rates);
  const factBase = txs.reduce((s, t) => s + t.baseAmount, 0);
  const closed = item.status === 'done' || item.status === 'skipped';
  const remainingBase = closed ? 0 : Math.max(0, plannedBase - factBase);
  const progress = item.status === 'done' ? 1 : plannedBase > 0 ? Math.min(1, factBase / plannedBase) : 0;
  const overdue = !closed && !!item.dueDate && item.dueDate < today();
  return { item, plannedBase, factBase, remainingBase, progress, overdue, txs };
}

export function groupTxByPlan(txs: Transaction[]) {
  const m = new Map<string, Transaction[]>();
  for (const t of txs) {
    if (!t.planItemId) continue;
    const arr = m.get(t.planItemId);
    if (arr) arr.push(t);
    else m.set(t.planItemId, [t]);
  }
  return m;
}

export interface CategoryBreakdown {
  category: Category | undefined;
  categoryId: string;
  fact: number;
  plan: number;
}

export interface PeriodSummary {
  period: Period;
  items: PlanItemView[];
  incomes: PlanItemView[];
  expenses: PlanItemView[];
  planIncome: number;
  planExpense: number;
  gotIncome: number;
  paidExpense: number;
  toReceive: number;
  toPay: number;
  factIncome: number;
  factExpense: number;
  unplannedExpense: number;
  cashNow: number;
  /** Свободно до конца периода = на руках + ещё придёт − ещё платить */
  free: number;
  daysLeft: number;
  perDay: number;
  isCurrent: boolean;
  overdue: PlanItemView[];
  upcoming: PlanItemView[];
  breakdown: CategoryBreakdown[];
  limits: { category: Category; spent: number; limit: number }[];
  doneCount: number;
  totalCount: number;
}

export function summarize(period: Period, data: AppData): PeriodSummary {
  const { rates } = data.settings;
  const txByPlan = groupTxByPlan(data.transactions);
  const items = data.planItems
    .filter(i => i.periodId === period.id)
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
    .map(i => viewPlanItem(i, txByPlan, rates));

  const active = items.filter(v => v.item.status !== 'skipped');
  const incomes = items.filter(v => v.item.kind === 'income');
  const expenses = items.filter(v => v.item.kind === 'expense');
  const sum = (arr: PlanItemView[], f: (v: PlanItemView) => number) => arr.reduce((s, v) => s + f(v), 0);

  const activeInc = active.filter(v => v.item.kind === 'income');
  const activeExp = active.filter(v => v.item.kind === 'expense');

  const periodTx = data.transactions.filter(t => t.date >= period.start && t.date <= period.end);
  const factIncome = periodTx.filter(t => t.kind === 'income').reduce((s, t) => s + t.baseAmount, 0);
  const factExpense = periodTx.filter(t => t.kind === 'expense').reduce((s, t) => s + t.baseAmount, 0);
  const unplannedExpense = periodTx
    .filter(t => t.kind === 'expense' && !t.planItemId)
    .reduce((s, t) => s + t.baseAmount, 0);

  const toReceive = sum(activeInc, v => v.remainingBase);
  const toPay = sum(activeExp, v => v.remainingBase);
  const cashNow = totalCash(data);
  const free = cashNow + toReceive - toPay;

  const t = today();
  const isCurrent = t >= period.start && t <= period.end;
  const daysLeft = t > period.end ? 0 : daysBetween(t < period.start ? period.start : t, period.end) + 1;
  const perDay = daysLeft > 0 ? free / daysLeft : 0;

  const open = items.filter(v => v.item.status === 'planned' || v.item.status === 'partial');
  const overdue = open.filter(v => v.overdue).sort((a, b) => (a.item.dueDate! < b.item.dueDate! ? -1 : 1));
  const upcoming = open
    .filter(v => !v.overdue && v.item.dueDate)
    .sort((a, b) => (a.item.dueDate! < b.item.dueDate! ? -1 : 1));

  // Разбивка расходов по категориям: факт + оставшийся план
  const catMap = new Map(data.categories.map(c => [c.id, c]));
  const br = new Map<string, CategoryBreakdown>();
  const bucket = (id: string) => {
    let b = br.get(id);
    if (!b) {
      b = { categoryId: id, category: catMap.get(id), fact: 0, plan: 0 };
      br.set(id, b);
    }
    return b;
  };
  for (const tx of periodTx) if (tx.kind === 'expense') bucket(tx.categoryId ?? '_none').fact += tx.baseAmount;
  for (const v of activeExp) bucket(v.item.categoryId ?? '_none').plan += v.remainingBase;
  const breakdown = [...br.values()].sort((a, b) => b.fact + b.plan - (a.fact + a.plan));

  const limits = data.categories
    .filter(c => c.kind === 'expense' && !c.archived && c.limit && c.limit > 0)
    .map(c => ({
      category: c,
      limit: c.limit!,
      spent: periodTx.filter(tx => tx.kind === 'expense' && tx.categoryId === c.id).reduce((s, tx) => s + tx.baseAmount, 0)
    }));

  return {
    period,
    items,
    incomes,
    expenses,
    planIncome: sum(activeInc, v => v.plannedBase),
    planExpense: sum(activeExp, v => v.plannedBase),
    gotIncome: sum(activeInc, v => v.factBase),
    paidExpense: sum(activeExp, v => v.factBase),
    toReceive,
    toPay,
    factIncome,
    factExpense,
    unplannedExpense,
    cashNow,
    free,
    daysLeft,
    perDay,
    isCurrent,
    overdue,
    upcoming,
    breakdown,
    limits,
    doneCount: items.filter(v => v.item.status === 'done' || v.item.status === 'skipped').length,
    totalCount: items.length
  };
}

/** Активный период: из настроек, иначе тот, что содержит сегодня, иначе последний */
export function pickActivePeriod(periods: Period[], activeId?: string) {
  if (activeId) {
    const p = periods.find(x => x.id === activeId);
    if (p) return p;
  }
  const t = today();
  return (
    periods.find(p => t >= p.start && t <= p.end) ??
    [...periods].sort((a, b) => (a.start < b.start ? 1 : -1))[0]
  );
}

/* ───────────── Цели накопления ───────────── */

export interface GoalView {
  goal: Goal;
  /** Привязанный счёт (если есть и не в архиве) */
  account?: Account;
  /** Накоплено, в валюте цели */
  saved: number;
  /** Сколько осталось, в валюте цели (0, если достигнута) */
  left: number;
  /** Доля 0…1+ */
  ratio: number;
  reached: boolean;
  /** Дней до срока (может быть < 0) */
  daysLeft?: number;
  /** Сколько откладывать в месяц, чтобы успеть к сроку */
  monthly?: number;
  overdue: boolean;
}

/** Среднее число дней в месяце — для «в месяц до срока» */
const MONTH_DAYS = 30.44;

export function goalView(goal: Goal, data: Pick<AppData, 'accounts' | 'transactions' | 'settings'>, ref = today()): GoalView {
  const { rates } = data.settings;
  const account = goal.accountId ? data.accounts.find(a => a.id === goal.accountId && !a.archived) : undefined;
  const saved = account
    ? Math.max(0, fromBase(toBase(accountBalance(account, data.transactions), account.currency, rates), goal.currency, rates))
    : goal.saved;
  const left = Math.max(0, goal.target - saved);
  const reached = goal.target > 0 && left < 0.005;
  const ratio = goal.target > 0 ? saved / goal.target : 0;
  const v: GoalView = { goal, account, saved, left, ratio, reached, overdue: false };
  if (goal.deadline) {
    v.daysLeft = daysBetween(ref, goal.deadline);
    v.overdue = !reached && v.daysLeft < 0;
    if (!reached && v.daysLeft >= 0) v.monthly = left / Math.max(1, Math.ceil(v.daysLeft / MONTH_DAYS));
  }
  return v;
}

export function goalViews(data: AppData) {
  return [...data.goals].sort((a, b) => a.order - b.order).map(g => goalView(g, data));
}
