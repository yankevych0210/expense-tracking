/**
 * Динамика баланса и накоплений: баланс на конец каждого дня, восстановленный по операциям.
 * Валюты переводятся по текущему курсу (иначе график прыгал бы от курса, а не от ваших денег).
 */
import type { ISODate } from '../db/types';
import type { AppData } from './calc';
import { addDays, addMonths, daysBetween, today } from './dates';
import { toBase } from './money';

export type HistoryRange = '1m' | '3m' | '6m' | '1y' | 'all';

export interface BalancePoint {
  date: ISODate;
  /** Все счета (кроме архивных), ₴ */
  total: number;
  /** Счета накоплений, ₴ */
  savings: number;
}

export interface MonthRow {
  /** YYYY-MM */
  month: string;
  /** Последний день месяца в диапазоне */
  date: ISODate;
  total: number;
  savings: number;
  /** Изменение за месяц */
  dTotal: number;
  dSavings: number;
}

export interface BalanceHistory {
  from: ISODate;
  to: ISODate;
  points: BalancePoint[];
  hasSavings: boolean;
  months: MonthRow[];
}

export function rangeStart(range: HistoryRange, data: Pick<AppData, 'transactions'>, ref = today()): ISODate {
  if (range === 'all') {
    const first = data.transactions.reduce<string | undefined>((m, t) => (!m || t.date < m ? t.date : m), undefined);
    return first && first < ref ? addDays(first, -1) : addDays(ref, -30);
  }
  const months = { '1m': 1, '3m': 3, '6m': 6, '1y': 12 }[range];
  return addMonths(ref, -months);
}

export function balanceHistory(data: AppData, from: ISODate, to = today()): BalanceHistory {
  const { rates } = data.settings;
  const accounts = data.accounts.filter(a => !a.archived);
  const bal = new Map(accounts.map(a => [a.id, a.initialBalance]));
  const apply = (id: string | undefined, delta: number) => {
    if (id && bal.has(id)) bal.set(id, bal.get(id)! + delta);
  };
  const txs = [...data.transactions].filter(t => t.date <= to).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const applyTx = (t: (typeof txs)[number]) => {
    if (t.kind === 'income') apply(t.accountId, t.amount);
    else if (t.kind === 'expense') apply(t.accountId, -t.amount);
    else {
      apply(t.accountId, -t.amount);
      apply(t.toAccountId, t.toAmount ?? t.amount);
    }
  };
  const snapshot = (date: ISODate): BalancePoint => {
    let total = 0;
    let savings = 0;
    for (const a of accounts) {
      const v = toBase(bal.get(a.id)!, a.currency, rates);
      total += v;
      if (a.kind === 'savings') savings += v;
    }
    return { date, total, savings };
  };

  let i = 0;
  while (i < txs.length && txs[i].date <= from) applyTx(txs[i++]);
  const points: BalancePoint[] = [snapshot(from)];
  const n = daysBetween(from, to);
  for (let d = 1; d <= n; d++) {
    const date = addDays(from, d);
    while (i < txs.length && txs[i].date === date) applyTx(txs[i++]);
    points.push(snapshot(date));
  }

  // Итоги по месяцам: баланс на последний день месяца в диапазоне и изменение к прошлому
  const months: MonthRow[] = [];
  let prev = points[0];
  for (let k = 1; k < points.length; k++) {
    const p = points[k];
    const last = k === points.length - 1 || points[k + 1].date.slice(0, 7) !== p.date.slice(0, 7);
    if (!last) continue;
    months.push({ month: p.date.slice(0, 7), date: p.date, total: p.total, savings: p.savings, dTotal: p.total - prev.total, dSavings: p.savings - prev.savings });
    prev = p;
  }

  return { from, to, points, hasSavings: accounts.some(a => a.kind === 'savings'), months };
}
