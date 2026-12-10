/**
 * Нативное приложение (Capacitor, iOS/Android): адрес сервера, файлы и виджет на главном экране.
 * В браузере и PWA всё это не используется.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { AppData, PeriodSummary } from './calc';
import { availableNow } from './available';

export const isNative = Capacitor.isNativePlatform();

/** Публичный адрес приложения — для синхронизации и ссылок-приглашений из нативного приложения */
export const PUBLIC_URL = 'https://expense-tracking-rust.vercel.app';
export const apiBase = isNative ? PUBLIC_URL : '';

/** Что показывает виджет. «В день» виджет считает сам — оно меняется каждую полночь */
export interface WidgetData {
  /** false — нет текущего периода: виджет предлагает открыть приложение */
  ok: boolean;
  /** Свободно до конца периода, ₴ */
  free?: number;
  /** Свободно прямо сейчас, ₴ */
  now?: number;
  /** Первый и последний день периода, YYYY-MM-DD */
  start?: string;
  end?: string;
  /** Когда обновлено, мс */
  updatedAt: number;
}

interface WidgetPlugin {
  update(data: WidgetData): Promise<void>;
}

const Widget = registerPlugin<WidgetPlugin>('KopilkaWidget');

let last = '';
/** Передать числа виджету (только в нативном приложении и только если они изменились) */
export function updateWidget(summary: PeriodSummary | undefined, data: AppData) {
  if (!isNative) return;
  const d: Omit<WidgetData, 'updatedAt'> =
    summary && summary.isCurrent
      ? {
          ok: true,
          free: Math.round(summary.free),
          now: Math.round(availableNow(summary, data)?.available ?? summary.free),
          start: summary.period.start,
          end: summary.period.end
        }
      : { ok: false };
  const key = JSON.stringify(d);
  if (key === last) return;
  last = key;
  Widget.update({ ...d, updatedAt: Date.now() }).catch(() => (last = ''));
}

/** Сохранить файл и открыть «Поделиться» (в нативном приложении нет скачивания в браузере) */
export async function shareNativeFile(content: string, name: string, title: string) {
  const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
  const { uri } = await Filesystem.writeFile({ path: name, data: content, directory: Directory.Cache, encoding: Encoding.UTF8 });
  try {
    await Share.share({ title, files: [uri] });
    return 'shared' as const;
  } catch (e) {
    if (/cancel/i.test((e as Error).message)) return 'cancelled' as const;
    throw e;
  }
}
