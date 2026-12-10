/**
 * Напоминания о сроках. Сервера нет, поэтому три механизма:
 * 1) календарь (.ics с будильниками) — работает при закрытом приложении;
 * 2) число на иконке (Badging API) — обновляется при каждом открытии;
 * 3) уведомление при открытии приложения — не чаще раза в день.
 */
import type { PlanItem, ReminderSettings, Settings } from '../db/types';
import { isNative, shareNativeFile } from './native';
import { addDays, daysBetween, fromISO, today } from './dates';
import { fmt, planNet, toBase } from './money';

export const DEFAULT_REMINDERS: ReminderSettings = { notify: false, daysBefore: 1, time: '09:00', badge: true };
/** Суммы списка: к оплате (расходы) и ожидается (доходы) */
export function dueTotals(list: DueItem[]) {
  let pay = 0;
  let get = 0;
  for (const d of list) d.item.kind === 'income' ? (get += d.amount) : (pay += d.amount);
  return { pay, get };
}

/** «к оплате 4 800 ₴ · ожидается +26 125 ₴» */
export function totalsText(list: DueItem[]) {
  const { pay, get } = dueTotals(list);
  return [pay > 0 && `к оплате ${fmt(pay)}`, get > 0 && `ожидается +${fmt(get)}`].filter(Boolean).join(' · ');
}

export const reminderSettings = (s: Settings): ReminderSettings => ({ ...DEFAULT_REMINDERS, ...s.reminders });

export interface DueItem {
  item: PlanItem;
  /** Остаток к оплате/получению в гривне — без учёта частичных оплат, их учитывает вызывающий */
  amount: number;
  /** Дней до срока: <0 просрочено, 0 сегодня */
  days: number;
}

export interface DueGroups {
  overdue: DueItem[];
  today: DueItem[];
  soon: DueItem[];
  /** Сколько показать на значке: просрочено + сегодня */
  urgentCount: number;
  all: DueItem[];
}

const isOpen = (i: PlanItem) => i.status === 'planned' || i.status === 'partial';

/** Открытые статьи со сроком до «сегодня + daysBefore» (по всем периодам) */
export function collectDue(items: PlanItem[], settings: Settings, remaining?: Map<string, number>): DueGroups {
  const r = reminderSettings(settings);
  const t = today();
  const horizon = addDays(t, Math.max(0, r.daysBefore));
  const all = items
    .filter(i => isOpen(i) && i.dueDate && i.dueDate <= horizon)
    .map(i => ({
      item: i,
      amount: remaining?.get(i.id) ?? toBase(planNet(i), i.currency, settings.rates),
      days: daysBetween(t, i.dueDate!)
    }))
    .sort((a, b) => a.days - b.days || a.item.order - b.item.order);
  const overdue = all.filter(d => d.days < 0);
  const todayList = all.filter(d => d.days === 0);
  const soon = all.filter(d => d.days > 0);
  return { overdue, today: todayList, soon, urgentCount: overdue.length + todayList.length, all };
}

/* ───────────── Значок на иконке ───────────── */

export function updateAppBadge(count: number, enabled: boolean) {
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  try {
    if (enabled && count > 0) nav.setAppBadge?.(count)?.catch(() => {});
    else nav.clearAppBadge?.()?.catch(() => {});
  } catch {
    /* не поддерживается */
  }
}

/* ───────────── Уведомления ───────────── */

export const notificationsSupported = () => typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator;

export async function requestNotifications(): Promise<NotificationPermission | 'unsupported'> {
  if (!notificationsSupported()) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  return Notification.requestPermission();
}

const NOTIFIED_KEY = 'kopilka.notified';

/** Одно сводное уведомление в день, если есть просроченные или сегодняшние платежи */
export async function notifyIfDue(g: DueGroups, settings: Settings) {
  const r = reminderSettings(settings);
  if (!r.notify || !notificationsSupported() || Notification.permission !== 'granted') return;
  const urgent = [...g.overdue, ...g.today, ...g.soon.filter(d => d.days <= r.daysBefore)];
  if (!urgent.length) return;
  const t = today();
  if (localStorage.getItem(NOTIFIED_KEY) === t) return;
  const parts: string[] = [];
  if (g.overdue.length) parts.push(`просрочено ${g.overdue.length}`);
  if (g.today.length) parts.push(`сегодня ${g.today.length}`);
  if (g.soon.length) parts.push(`скоро ${g.soon.length}`);
  const body = totalsText(urgent) + '\n' + urgent.slice(0, 4).map(d => `• ${d.item.title} — ${fmt(d.amount)}`).join('\n') + (urgent.length > 4 ? `\n…и ещё ${urgent.length - 4}` : '');
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(`Платежи: ${parts.join(', ')}`, {
      body,
      tag: 'kopilka-due',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url: '/#plan' }
    });
    localStorage.setItem(NOTIFIED_KEY, t);
  } catch {
    /* браузер не дал показать — не критично */
  }
}

/* ───────────── Календарь (.ics) ───────────── */

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, m => '\\' + m);
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** RFC 5545: строка не длиннее 75 октетов (кириллица — 2 байта на символ), перенос — CRLF + пробел */
const enc = new TextEncoder();
function fold(line: string) {
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (bytes + b > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = '';
      bytes = 0;
    }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}

/**
 * Файл календаря: событие в день срока в заданное время + будильники
 * в момент события и за `daysBefore` дней. UID стабилен — повторный импорт обновляет событие
 * в календарях, которые это поддерживают.
 */
export function buildICS(items: { item: PlanItem; amount: number }[], r: ReminderSettings) {
  const [hh, mm] = (r.time || '09:00').split(':').map(n => Number(n) || 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Kopilka//Budget reminders//RU',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Копилка — платежи'
  ];
  for (const { item, amount } of items) {
    if (!item.dueDate) continue;
    const d = fromISO(item.dueDate);
    const ymd = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
    const start = `${ymd}T${pad(hh)}${pad(mm)}00`;
    const endMin = hh * 60 + mm + 15;
    const end = `${ymd}T${pad(Math.min(23, Math.floor(endMin / 60)))}${pad(endMin >= 24 * 60 ? 59 : endMin % 60)}00`;
    const verb = item.kind === 'income' ? 'Поступление' : 'Оплатить';
    lines.push(
      'BEGIN:VEVENT',
      `UID:${item.id}@kopilka`,
      `DTSTAMP:${stamp()}`,
      `DTSTART:${start}`,
      `DTEND:${end}`,
      (`SUMMARY:${esc(`${verb}: ${item.title} — ${fmt(amount).replace(/\u00a0|\u2009/g, ' ')}`)}`),
      (`DESCRIPTION:${esc(`${item.note ? item.note + '\n' : ''}Отметить в Копилке: ${location.origin}/#plan`)}`),
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${esc(item.title)}`,
      'TRIGGER:PT0M',
      'END:VALARM'
    );
    if (r.daysBefore > 0) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(item.title)}`, `TRIGGER:-P${r.daysBefore}D`, 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** Отдать файл: на телефоне — через «Поделиться» (можно открыть в Календаре), иначе скачать */
export function deliverICS(ics: string, name: string) {
  return deliverFile(ics, name, 'text/calendar', 'Напоминания о платежах');
}

/** Отдать файл: на телефоне — через «Поделиться» (можно сохранить в Файлы), иначе скачать */
export async function deliverFile(content: string, name: string, type: string, title: string) {
  if (isNative) return shareNativeFile(content, name, title);
  const file = new File([content], name, { type });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (matchMedia('(pointer: coarse)').matches && nav.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return 'shared' as const;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled' as const;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  return 'downloaded' as const;
}

/** Человекочитаемый срок для списка напоминаний */
export function dueLabel(days: number) {
  if (days < -1) return `просрочено на ${-days} дн.`;
  if (days === -1) return 'просрочено со вчера';
  if (days === 0) return 'сегодня';
  if (days === 1) return 'завтра';
  return `через ${days} дн.`;
}
