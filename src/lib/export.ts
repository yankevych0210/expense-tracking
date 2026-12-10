/**
 * Экспорт таблиц в CSV (Excel, Google Таблицы, Numbers) и в буфер обмена (вставка в Google Таблицы).
 * Только на устройстве: ничего никуда не отправляется.
 */
import type { AppData } from './calc';
import { accountBalance, goalView, groupTxByPlan, viewPlanItem } from './calc';
import { round2, toBase } from './money';
import type { PlanStatus, TxKind } from '../db/types';
import { ACCOUNT_KIND_LABEL } from '../screens/Accounts';

export type Cell = string | number | null | undefined;
export interface Table {
  /** Для имени файла, латиницей */
  slug: string;
  title: string;
  headers: string[];
  rows: Cell[][];
}

export type Dataset = 'transactions' | 'plan' | 'accounts' | 'goals';
/** `all` — всё время, иначе id периода */
export type Scope = 'all' | string;

export interface CsvFormat {
  /** Разделитель полей */
  sep: ',' | ';' | '\t';
  /** Десятичный разделитель */
  decimal: '.' | ',';
}

/** Как привыкли таблицы на этом устройстве: десятичная запятая → «;» (Excel в Украине), иначе «,» */
export function defaultFormat(locale?: string): CsvFormat {
  const dec = new Intl.NumberFormat(locale).formatToParts(1.5).find(p => p.type === 'decimal')?.value;
  return dec === ',' ? { sep: ';', decimal: ',' } : { sep: ',', decimal: '.' };
}

const KIND: Record<TxKind, string> = { income: 'Доход', expense: 'Расход', transfer: 'Перевод' };
const STATUS: Record<PlanStatus, string> = { planned: 'Запланировано', partial: 'Частично', done: 'Выполнено', skipped: 'Пропущено' };

function num(n: number, f: CsvFormat) {
  const s = String(round2(n));
  return f.decimal === ',' ? s.replace('.', ',') : s;
}

/** Текст с «=», «+», «−», «@» в начале таблица сочла бы формулой — экранируем апострофом */
function text(s: string) {
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

function field(c: Cell, f: CsvFormat) {
  if (c === null || c === undefined) return '';
  if (typeof c === 'number') return Number.isFinite(c) ? num(c, f) : '';
  const s = text(c);
  if (f.sep === '\t') return s.replace(/[\t\r\n]+/g, ' ');
  return s.includes(f.sep) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toDelimited(t: Table, f: CsvFormat) {
  const lines = [t.headers, ...t.rows].map(r => r.map(c => field(c, f)).join(f.sep));
  return lines.join(f.sep === '\t' ? '\n' : '\r\n');
}

/** CSV с BOM, чтобы Excel узнал UTF-8 и кириллица не превратилась в «кракозябры» */
export function toCSV(t: Table, f: CsvFormat) {
  return '﻿' + toDelimited(t, f);
}

function inScope(date: string, data: AppData, scope: Scope) {
  if (scope === 'all') return true;
  const p = data.periods.find(x => x.id === scope);
  return !!p && date >= p.start && date <= p.end;
}

export function buildTable(data: AppData, dataset: Dataset, scope: Scope): Table {
  const acc = new Map(data.accounts.map(a => [a.id, a]));
  const cat = new Map(data.categories.map(c => [c.id, c]));
  const plan = new Map(data.planItems.map(p => [p.id, p]));
  const { rates } = data.settings;

  if (dataset === 'transactions') {
    const txs = data.transactions
      .filter(t => inScope(t.date, data, scope))
      .sort((a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date < b.date ? -1 : 1));
    return {
      slug: 'operations',
      title: 'Операции',
      headers: ['Дата', 'Тип', 'Сумма', 'Валюта', 'Сумма, ₴', 'Счёт', 'На счёт', 'Зачислено', 'Категория', 'Статья плана', 'Комментарий'],
      rows: txs.map(t => {
        const sign = t.kind === 'expense' ? -1 : 1;
        const to = t.toAccountId ? acc.get(t.toAccountId) : undefined;
        return [
          t.date,
          KIND[t.kind],
          sign * t.amount,
          t.currency,
          t.kind === 'transfer' ? t.baseAmount : sign * t.baseAmount,
          acc.get(t.accountId)?.name,
          to?.name,
          t.kind === 'transfer' ? (t.toAmount ?? t.amount) : undefined,
          t.categoryId ? cat.get(t.categoryId)?.name : undefined,
          t.planItemId ? plan.get(t.planItemId)?.title : undefined,
          t.note
        ];
      })
    };
  }

  if (dataset === 'plan') {
    const periods = data.periods.filter(p => scope === 'all' || p.id === scope);
    const order = new Map(periods.map((p, i) => [p.id, i]));
    const txByPlan = groupTxByPlan(data.transactions);
    const items = data.planItems
      .filter(i => order.has(i.periodId))
      .sort((a, b) => order.get(a.periodId)! - order.get(b.periodId)! || (a.kind === b.kind ? a.order - b.order : a.kind === 'income' ? -1 : 1));
    const pname = new Map(periods.map(p => [p.id, p.name]));
    return {
      slug: 'plan',
      title: 'План',
      headers: ['Период', 'Тип', 'Статья', 'Сумма', 'Валюта', 'Налог, %', 'План, ₴', 'Факт, ₴', 'Осталось, ₴', 'Статус', 'Срок', 'Категория', 'Счёт', 'Регулярная', 'Заметка'],
      rows: items.map(i => {
        const v = viewPlanItem(i, txByPlan, rates);
        return [
          pname.get(i.periodId),
          i.kind === 'income' ? 'Доход' : 'Расход',
          i.title,
          i.amount,
          i.currency,
          i.taxPercent || undefined,
          v.plannedBase,
          v.factBase,
          v.remainingBase,
          STATUS[i.status],
          i.dueDate,
          i.categoryId ? cat.get(i.categoryId)?.name : undefined,
          i.accountId ? acc.get(i.accountId)?.name : undefined,
          i.recurring ? 'да' : '',
          i.note
        ];
      })
    };
  }

  if (dataset === 'accounts') {
    return {
      slug: 'accounts',
      title: 'Счета',
      headers: ['Счёт', 'Тип', 'Валюта', 'Баланс', 'Баланс, ₴', 'В архиве'],
      rows: data.accounts.map(a => {
        const b = accountBalance(a, data.transactions);
        return [a.name, ACCOUNT_KIND_LABEL[a.kind], a.currency, b, toBase(b, a.currency, rates), a.archived ? 'да' : ''];
      })
    };
  }

  return {
    slug: 'goals',
    title: 'Цели',
    headers: ['Цель', 'Нужно', 'Валюта', 'Накоплено', 'Осталось', 'Прогресс, %', 'Срок', 'Счёт'],
    rows: [...data.goals]
      .sort((a, b) => a.order - b.order)
      .map(g => {
        const v = goalView(g, data);
        return [g.name, g.target, g.currency, v.saved, v.left, Math.floor(Math.min(1, v.ratio) * 100), g.deadline, v.account?.name];
      })
  };
}

export function fileName(t: Table, data: AppData, scope: Scope) {
  const p = scope === 'all' ? undefined : data.periods.find(x => x.id === scope);
  const range = t.slug === 'accounts' || t.slug === 'goals' ? new Date().toISOString().slice(0, 10) : p ? `${p.start}_${p.end}` : 'all';
  return `kopilka-${t.slug}-${range}.csv`;
}
