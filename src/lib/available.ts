/**
 * «Свободно прямо сейчас» — сколько можно потратить сегодня, чтобы все платежи по плану
 * прошли вовремя: доходы считаются только в день прихода, счета накоплений и отложенное на цели не трогаем.
 */
import type { ISODate } from '../db/types';
import { accountBalance, goalView, type AppData, type PeriodSummary } from './calc';
import { planEvents, type ForecastEvent } from './forecast';
import { toBase } from './money';
import { today } from './dates';

export interface Available {
  /** На картах, наличными и т.п. — все счета, кроме накоплений */
  spendable: number;
  /** На счетах накоплений (не трогаем) */
  savings: number;
  /** Отложено на цели отметками (без своего счёта) */
  reserved: number;
  /** Сколько нужно держать под платежи, пока не придут деньги */
  mustPay: number;
  /** До какого дня копятся платежи (самая «тяжёлая» точка) */
  until?: ISODate;
  /** Платежи до этого дня */
  payments: ForecastEvent[];
  /** Ближайший доход после этого дня */
  nextIncome?: ForecastEvent;
  /** Можно потратить сейчас */
  available: number;
}

export function availableNow(s: PeriodSummary, data: AppData, ref = today()): Available | null {
  if (!s.isCurrent) return null;
  const { rates } = data.settings;
  let spendable = 0;
  let savings = 0;
  for (const a of data.accounts) {
    if (a.archived) continue;
    const v = toBase(accountBalance(a, data.transactions), a.currency, rates);
    if (a.kind === 'savings') savings += v;
    else spendable += v;
  }
  const reserved = data.goals
    .filter(g => !g.accountId || !data.accounts.some(a => a.id === g.accountId && !a.archived))
    .reduce((sum, g) => sum + toBase(goalView(g, data, ref).saved, g.currency, rates), 0);

  const start = ref < s.period.start ? s.period.start : ref;
  const events = planEvents(s, start);
  // Самая глубокая точка накопленного «платежи − доходы» по датам
  let running = 0;
  let min = 0;
  let until: ISODate | undefined;
  for (let i = 0; i < events.length; i++) {
    running += events[i].amount;
    const lastOfDay = i === events.length - 1 || events[i + 1].date !== events[i].date;
    if (lastOfDay && running < min - 0.005) {
      min = running;
      until = events[i].date;
    }
  }
  const payments = until ? events.filter(e => e.amount < 0 && e.date <= until!) : [];
  const nextIncome = events.find(e => e.amount > 0 && (!until || e.date > until));
  return { spendable, savings, reserved, mustPay: -min, until, payments, nextIncome, available: spendable - reserved + min };
}
