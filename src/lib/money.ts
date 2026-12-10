import type { Currency, PlanItem, Settings } from '../db/types';

export const CURRENCY_SYMBOL: Record<Currency, string> = {
  UAH: '₴',
  USD: '$',
  EUR: '€',
  USDT: 'USDT'
};

const groupDigits = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** 12 345 ₴ · −1 200 ₴ · $1 720.20 */
export function fmt(value: number, currency: Currency = 'UAH', opts: { sign?: boolean; decimals?: number } = {}) {
  const v = Number.isFinite(value) ? value : 0;
  const decimals = opts.decimals ?? (currency === 'UAH' ? 0 : Math.abs(v % 1) > 0.004 ? 2 : 0);
  const abs = Math.abs(v).toFixed(decimals);
  const [int, frac] = abs.split('.');
  const num = groupDigits(int) + (frac ? '.' + frac : '');
  const minus = v < -0.004 && Math.round(Math.abs(v) * 10 ** decimals) !== 0;
  const sign = minus ? '−' : opts.sign && v > 0.004 ? '+' : '';
  if (currency === 'USD' || currency === 'EUR') return `${sign}${CURRENCY_SYMBOL[currency]}${num}`;
  return `${sign}${num} ${CURRENCY_SYMBOL[currency]}`;
}

/** Только число с разделителями */
export function fmtNum(value: number) {
  return (value < 0 ? '−' : '') + groupDigits(Math.round(Math.abs(value)).toString());
}

/** «1 500,50» → 1500.5 */
export function parseAmount(raw: string): number {
  const cleaned = raw.replace(/[\s  ]/g, '').replace(',', '.').replace(/[^\d.\-]/g, '');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function toBase(amount: number, currency: Currency, rates: Settings['rates']) {
  if (currency === 'UAH') return amount;
  return amount * (rates[currency] || 0);
}

export function fromBase(amountUah: number, currency: Currency, rates: Settings['rates']) {
  if (currency === 'UAH') return amountUah;
  const r = rates[currency] || 0;
  return r ? amountUah / r : 0;
}

/** Плановая сумма статьи после налога, в её валюте */
export function planNet(item: Pick<PlanItem, 'amount' | 'taxPercent'>) {
  const tax = item.taxPercent ? Math.min(99, Math.max(0, item.taxPercent)) : 0;
  return item.amount * (1 - tax / 100);
}

export const round2 = (n: number) => Math.round(n * 100) / 100;
