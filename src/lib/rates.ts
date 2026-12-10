/**
 * Курсы валют из внешних источников. Запросы идут прямо из браузера (оба API отдают
 * CORS-заголовок), без нашего сервера; наружу уходит только сам запрос курса.
 *
 * НБУ — официальный курс. Монобанк — курс покупки/продажи банка; публичный API
 * разрешает запрос примерно раз в 5 минут, поэтому ответ кэшируется в памяти.
 */
import type { ISODate, MonoSide, RateProvider } from '../db/types';
import { round2 } from './money';
import { toISO } from './dates';

export type ForeignCurrency = 'USD' | 'EUR' | 'USDT';
type Rates = Record<ForeignCurrency, number>;

export interface FetchedRates {
  provider: RateProvider;
  /** Дата, на которую установлен курс */
  date: ISODate;
  /** Курсы НБУ */
  nbu?: Rates;
  /** Монобанк: покупка и продажа */
  mono?: Record<'USD' | 'EUR', { buy: number; sell: number }>;
}

export const PROVIDER_NAME: Record<RateProvider, string> = { nbu: 'НБУ', mono: 'Монобанк' };
export const SIDE_NAME: Record<MonoSide, string> = { buy: 'покупка', sell: 'продажа', mid: 'средний' };

async function getJSON<T>(url: string, name: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new Error(`Не удалось получить курс ${name} — проверьте интернет`);
  }
  if (res.status === 429) throw new Error(`${name} разрешает обновлять курс раз в несколько минут — попробуйте чуть позже`);
  if (!res.ok) throw new Error(`${name} не ответил (ошибка ${res.status})`);
  return res.json() as Promise<T>;
}

export async function fetchNbu(): Promise<FetchedRates> {
  const rows = await getJSON<{ cc: string; rate: number; exchangedate: string }[]>(
    'https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json',
    'НБУ'
  );
  const usd = rows.find(r => r.cc === 'USD');
  const eur = rows.find(r => r.cc === 'EUR');
  if (!usd?.rate || !eur?.rate) throw new Error('НБУ вернул неожиданный ответ');
  const [d, m, y] = usd.exchangedate.split('.');
  // USDT у НБУ нет — это доллар-стейблкоин, берём курс доллара
  return { provider: 'nbu', date: `${y}-${m}-${d}`, nbu: { USD: round2(usd.rate), EUR: round2(eur.rate), USDT: round2(usd.rate) } };
}

const MONO_TTL = 5 * 60_000;
let monoCache: { at: number; value: FetchedRates } | null = null;

export async function fetchMono(): Promise<FetchedRates> {
  if (monoCache && Date.now() - monoCache.at < MONO_TTL) return monoCache.value;
  const rows = await getJSON<{ currencyCodeA: number; currencyCodeB: number; date: number; rateBuy?: number; rateSell?: number }[]>(
    'https://api.monobank.ua/bank/currency',
    'Монобанк'
  );
  const pick = (code: number) => rows.find(r => r.currencyCodeA === code && r.currencyCodeB === 980);
  const usd = pick(840);
  const eur = pick(978);
  if (!usd?.rateBuy || !usd.rateSell || !eur?.rateBuy || !eur.rateSell) throw new Error('Монобанк вернул неожиданный ответ');
  const value: FetchedRates = {
    provider: 'mono',
    date: toISO(new Date(Math.max(usd.date, eur.date) * 1000)),
    mono: { USD: { buy: usd.rateBuy, sell: usd.rateSell }, EUR: { buy: eur.rateBuy, sell: eur.rateSell } }
  };
  monoCache = { at: Date.now(), value };
  return value;
}

export const fetchRates = (p: RateProvider) => (p === 'nbu' ? fetchNbu() : fetchMono());

/** Итоговые курсы для записи в настройки */
export function resolveRates(f: FetchedRates, side: MonoSide): Rates {
  if (f.nbu) return f.nbu;
  const m = f.mono!;
  const val = (c: 'USD' | 'EUR') => round2(side === 'buy' ? m[c].buy : side === 'sell' ? m[c].sell : (m[c].buy + m[c].sell) / 2);
  return { USD: val('USD'), EUR: val('EUR'), USDT: val('USD') };
}
