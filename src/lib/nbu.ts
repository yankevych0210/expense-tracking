/**
 * Официальный курс НБУ. Запрос идёт прямо из браузера (API отдаёт CORS-заголовок),
 * без нашего сервера; на НБУ уходит только сам запрос курса — никаких данных пользователя.
 */
import type { Currency, ISODate } from '../db/types';
import { round2 } from './money';

const API = 'https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json';

export interface NbuRates {
  /** Дата, на которую установлен курс */
  date: ISODate;
  rates: Record<Exclude<Currency, 'UAH'>, number>;
}

export async function fetchNbuRates(): Promise<NbuRates> {
  let rows: { cc: string; rate: number; exchangedate: string }[];
  try {
    const res = await fetch(API, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(String(res.status));
    rows = await res.json();
  } catch {
    throw new Error('Не удалось получить курс НБУ — проверьте интернет');
  }
  const usd = rows.find(r => r.cc === 'USD');
  const eur = rows.find(r => r.cc === 'EUR');
  if (!usd?.rate || !eur?.rate) throw new Error('НБУ вернул неожиданный ответ');
  const [d, m, y] = usd.exchangedate.split('.');
  return {
    date: `${y}-${m}-${d}`,
    // USDT у НБУ нет — это доллар-стейблкоин, берём курс доллара
    rates: { USD: round2(usd.rate), EUR: round2(eur.rate), USDT: round2(usd.rate) }
  };
}
