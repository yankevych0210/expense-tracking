/**
 * Прогноз «хватит ли до конца периода (до зарплаты)».
 * Моделируем баланс по дням: деньги на счетах сейчас → доходы и платежи плана в их даты →
 * каждый день минус средняя трата вне плана. Подробно — docs/ARCHITECTURE.md «Прогноз».
 */
import type { ISODate } from '../db/types';
import type { AppData, PeriodSummary } from './calc';
import { addDays, daysBetween, today } from './dates';

/** За сколько последних дней считаем среднюю трату вне плана */
export const RATE_WINDOW = 30;

export interface ForecastEvent {
  date: ISODate;
  title: string;
  /** + доход, − платёж, в гривне */
  amount: number;
  /** Срок не указан или уже прошёл — поставили на условную дату */
  assumed?: 'undated' | 'overdue';
}

export interface ForecastPoint {
  date: ISODate;
  /** Баланс на конец дня */
  balance: number;
  events: ForecastEvent[];
}

export type ForecastVerdict = 'ok' | 'gap' | 'short';

export interface Forecast {
  start: ISODate;
  end: ISODate;
  cash: number;
  /** Средняя трата вне плана в день */
  rate: number;
  /** За сколько дней посчитано среднее (0 — трат вне плана ещё нет) */
  rateDays: number;
  /** Уже потрачено вне плана сегодня */
  spentToday: number;
  /** Траты вне плана до конца периода по среднему */
  spendAhead: number;
  points: ForecastPoint[];
  events: ForecastEvent[];
  endBalance: number;
  min: ForecastPoint;
  /** Первый день, когда баланс уходит в минус */
  firstNegative?: ForecastPoint;
  verdict: ForecastVerdict;
  /** Сколько можно тратить вне плана в день, чтобы ни в один день не уйти в минус */
  safePerDay: number;
  nextIncome?: ForecastEvent;
}

/** Средняя трата вне плана за последние RATE_WINDOW дней (или с первой операции, если история короче) */
export function spendRate(data: Pick<AppData, 'transactions'>, ref = today()) {
  const unplanned = data.transactions.filter(t => t.kind === 'expense' && !t.planItemId && t.date <= ref);
  if (!unplanned.length) return { rate: 0, days: 0 };
  const first = unplanned.reduce((m, t) => (t.date < m ? t.date : m), ref);
  const from = [addDays(ref, -(RATE_WINDOW - 1)), first].sort()[1];
  const days = daysBetween(from, ref) + 1;
  const sum = unplanned.filter(t => t.date >= from).reduce((s, t) => s + t.baseAmount, 0);
  return { rate: sum / days, days };
}

/**
 * Остатки открытых статей периода — в их даты (с `start` по конец периода).
 * Осторожно: просроченное и платёж без срока — в `start`, доход без срока — в последний день.
 */
export function planEvents(s: PeriodSummary, start: ISODate): ForecastEvent[] {
  const end = s.period.end;
  const events: ForecastEvent[] = [];
  for (const v of s.items) {
    if (v.remainingBase <= 0 || v.item.status === 'skipped') continue;
    const income = v.item.kind === 'income';
    const due = v.item.dueDate;
    let date = due ?? (income ? end : start);
    let assumed: ForecastEvent['assumed'] = due ? undefined : 'undated';
    if (due && due < start) {
      date = start;
      assumed = 'overdue';
    }
    if (date > end) date = end;
    events.push({ date, title: v.item.title, amount: income ? v.remainingBase : -v.remainingBase, assumed });
  }
  return events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.amount - b.amount));
}

/** null — период не текущий или в нём не осталось дней */
export function buildForecast(s: PeriodSummary, data: Pick<AppData, 'transactions'>, ref = today()): Forecast | null {
  if (!s.isCurrent || ref > s.period.end) return null;
  const start = ref < s.period.start ? s.period.start : ref;
  const end = s.period.end;
  const nDays = daysBetween(start, end) + 1;
  const { rate, days: rateDays } = spendRate(data, ref);
  const spentToday = data.transactions.filter(t => t.kind === 'expense' && !t.planItemId && t.date === ref).reduce((sum, t) => sum + t.baseAmount, 0);

  const events = planEvents(s, start);

  const points: ForecastPoint[] = [];
  let balance = s.cashNow;
  // баланс без трат вне плана (сегодняшние уже потраченные возвращаем) — для «можно тратить в день»
  let noSpend = s.cashNow + (start === ref ? spentToday : 0);
  let safePerDay = Infinity;
  for (let i = 0; i < nDays; i++) {
    const date = addDays(start, i);
    const dayEvents = events.filter(e => e.date === date);
    const delta = dayEvents.reduce((sum, e) => sum + e.amount, 0);
    const spend = i === 0 && start === ref ? Math.max(0, rate - spentToday) : rate;
    balance += delta - spend;
    noSpend += delta;
    safePerDay = Math.min(safePerDay, noSpend / (i + 1));
    points.push({ date, balance, events: dayEvents });
  }

  const min = points.reduce((m, p) => (p.balance < m.balance ? p : m), points[0]);
  const endBalance = points[points.length - 1].balance;
  const firstNegative = points.find(p => p.balance < 0);
  const verdict: ForecastVerdict = endBalance < 0 ? 'short' : min.balance < 0 ? 'gap' : 'ok';
  const spendAhead = points.length ? s.cashNow + events.reduce((sum, e) => sum + e.amount, 0) - endBalance : 0;

  return {
    start,
    end,
    cash: s.cashNow,
    rate,
    rateDays,
    spentToday,
    spendAhead,
    points,
    events,
    endBalance,
    min,
    firstNegative,
    verdict,
    safePerDay: Math.max(0, safePerDay),
    nextIncome: events.find(e => e.amount > 0 && !e.assumed)
  };
}
