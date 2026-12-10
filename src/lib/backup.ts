/**
 * Резервная копия и напоминание о ней раз в неделю.
 * Состояние — в settings.backup: синхронизируется, поэтому копия с любого устройства засчитывается на всех.
 */
import { exportBackup, getSettings, updateSettings } from '../db/ops';
import type { BackupState, Settings } from '../db/types';
import { deliverFile } from './reminders';
import { plural, today } from './dates';

const DAY = 86_400_000;
export const BACKUP_EVERY_DAYS = 7;

/** Скачать (или «Поделиться» на телефоне) копию и отложить напоминание на неделю */
export async function downloadBackup() {
  const backup = await exportBackup();
  const res = await deliverFile(JSON.stringify(backup, null, 2), `kopilka-backup-${today()}.json`, 'application/json', 'Резервная копия Копилки');
  if (res !== 'cancelled') {
    const s = await getSettings();
    const now = Date.now();
    await updateSettings({ backup: { ...s.backup, lastAt: now, remindAfter: now + BACKUP_EVERY_DAYS * DAY } });
  }
  return res;
}

/** Первый отсчёт: неделя с момента, когда приложение начали использовать (или обновили) */
export async function initBackupReminder(s: Settings) {
  if (!s.backup) await updateSettings({ backup: { remindAfter: Date.now() + BACKUP_EVERY_DAYS * DAY } });
}

export const backupDue = (s: Settings, now = Date.now()) => !!s.backup && !s.backup.off && now >= s.backup.remindAfter;

export async function snoozeBackup(days = 1) {
  const s = await getSettings();
  const b: BackupState = s.backup ?? { remindAfter: 0 };
  await updateSettings({ backup: { ...b, remindAfter: Date.now() + days * DAY } });
}

export async function setBackupReminder(on: boolean) {
  const s = await getSettings();
  const b: BackupState = s.backup ?? { remindAfter: Date.now() + BACKUP_EVERY_DAYS * DAY };
  await updateSettings({ backup: { ...b, off: !on } });
}

/** «сегодня», «вчера», «9 дней назад», «ещё не делали» */
export function backupAgo(lastAt?: number, now = Date.now()) {
  if (!lastAt) return 'ещё не делали';
  const days = Math.floor((new Date(now).setHours(0, 0, 0, 0) - new Date(lastAt).setHours(0, 0, 0, 0)) / DAY);
  if (days <= 0) return 'сегодня';
  if (days === 1) return 'вчера';
  return `${days} ${plural(days, 'день', 'дня', 'дней')} назад`;
}
