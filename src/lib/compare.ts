/**
 * Сравнение периодов: план и факт доходов и расходов по каждому периоду,
 * расходы по категориям для выбранного периода с прошлым для сравнения.
 */
import type { Category, Period } from '../db/types';
import { type AppData, groupTxByPlan, viewPlanItem } from './calc';
import { daysBetween, fromISO, MONTHS_NOM, today } from './dates';

export interface PeriodStats {
  period: Period;
  /** Период ещё идёт (факт неполный) */
  ongoing: boolean;
  /** Ещё не начался */
  future: boolean;
  planIncome: number;
  factIncome: number;
  /** Обязательные расходы по плану (статьи, без пропущенных) */
  planExpense: number;
  /** Расходы, привязанные к статьям плана */
  paidPlanned: number;
  /** Расходы вне плана */
  unplanned: number;
  /** Все расходы = по плану + вне плана */
  factExpense: number;
  /** Доходы − расходы по факту */
  net: number;
  /** Доля периода, которая уже прошла (1 — завершён) */
  elapsed: number;
}

export function periodStats(period: Period, data: AppData, ref = today()): PeriodStats {
  const { rates } = data.settings;
  const txByPlan = groupTxByPlan(data.transactions);
  const items = data.planItems.filter(i => i.periodId === period.id && i.status !== 'skipped').map(i => viewPlanItem(i, txByPlan, rates));
  const txs = data.transactions.filter(t => t.date >= period.start && t.date <= period.end);
  const sum = (arr: { baseAmount: number }[]) => arr.reduce((s, t) => s + t.baseAmount, 0);
  const exp = txs.filter(t => t.kind === 'expense');
  const paidPlanned = sum(exp.filter(t => t.planItemId));
  const unplanned = sum(exp.filter(t => !t.planItemId));
  const factIncome = sum(txs.filter(t => t.kind === 'income'));
  const total = daysBetween(period.start, period.end) + 1;
  const elapsed = ref > period.end ? 1 : ref < period.start ? 0 : (daysBetween(period.start, ref) + 1) / total;
  return {
    period,
    ongoing: ref >= period.start && ref <= period.end,
    future: ref < period.start,
    planIncome: items.filter(v => v.item.kind === 'income').reduce((s, v) => s + v.plannedBase, 0),
    factIncome,
    planExpense: items.filter(v => v.item.kind === 'expense').reduce((s, v) => s + v.plannedBase, 0),
    paidPlanned,
    unplanned,
    factExpense: paidPlanned + unplanned,
    net: factIncome - paidPlanned - unplanned,
    elapsed
  };
}

/** Последние `limit` периодов по дате начала (будущие — не дальше текущего) — от старых к новым */
export function compareStats(data: AppData, limit = 12, ref = today()) {
  return [...data.periods]
    .filter(p => p.start <= ref)
    .sort((a, b) => (a.start < b.start ? -1 : 1))
    .slice(-limit)
    .map(p => periodStats(p, data, ref));
}

export interface CategoryRow {
  categoryId: string;
  category?: Category;
  plan: number;
  fact: number;
  /** Факт этой категории в предыдущем периоде */
  prev?: number;
}

/** Расходы по категориям: план (статьи) и факт (все траты), плюс факт прошлого периода */
export function categoryRows(period: Period, prev: Period | undefined, data: AppData): CategoryRow[] {
  const { rates } = data.settings;
  const txByPlan = groupTxByPlan(data.transactions);
  const catMap = new Map(data.categories.map(c => [c.id, c]));
  const rows = new Map<string, CategoryRow>();
  const row = (id: string) => {
    let r = rows.get(id);
    if (!r) rows.set(id, (r = { categoryId: id, category: catMap.get(id), plan: 0, fact: 0 }));
    return r;
  };
  for (const i of data.planItems) {
    if (i.periodId !== period.id || i.kind !== 'expense' || i.status === 'skipped') continue;
    row(i.categoryId ?? '_none').plan += viewPlanItem(i, txByPlan, rates).plannedBase;
  }
  const factIn = (p: Period) => {
    const m = new Map<string, number>();
    for (const t of data.transactions) {
      if (t.kind !== 'expense' || t.date < p.start || t.date > p.end) continue;
      const id = t.categoryId ?? '_none';
      m.set(id, (m.get(id) ?? 0) + t.baseAmount);
    }
    return m;
  };
  for (const [id, v] of factIn(period)) row(id).fact = v;
  if (prev) {
    const pm = factIn(prev);
    for (const r of rows.values()) r.prev = pm.get(r.categoryId) ?? 0;
  }
  return [...rows.values()].filter(r => r.plan > 0.5 || r.fact > 0.5).sort((a, b) => Math.max(b.fact, b.plan) - Math.max(a.fact, a.plan));
}

/** Короткая подпись периода для оси: «дек», «янв ’27», «1–15 дек» */
export function periodShort(p: Period, prevStart?: string) {
  const s = fromISO(p.start);
  const e = fromISO(p.end);
  const short = MONTHS_NOM[s.getMonth()].slice(0, 3).toLowerCase();
  const isMonth = s.getDate() === 1 && e.getMonth() === s.getMonth() && new Date(e.getFullYear(), e.getMonth(), e.getDate() + 1).getDate() === 1;
  const year = !prevStart || fromISO(prevStart).getFullYear() !== s.getFullYear() ? ` ’${String(s.getFullYear()).slice(2)}` : '';
  if (isMonth) return short + year;
  const eShort = MONTHS_NOM[e.getMonth()].slice(0, 3).toLowerCase();
  return (s.getMonth() === e.getMonth() ? `${s.getDate()}–${e.getDate()} ${short}` : `${s.getDate()} ${short} – ${e.getDate()} ${eShort}`) + year;
}
