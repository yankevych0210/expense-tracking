import { DatabaseBackup, X } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { backupAgo, backupDue, downloadBackup, snoozeBackup } from '../lib/backup';
import { useSyncStatus } from '../sync/engine';

/** Напоминание на «Обзоре», если резервной копии не было неделю */
export function BackupReminder() {
  const { data } = useApp();
  const sync = useSyncStatus();
  const s = data.settings;
  // Новичку сначала — балансы, копия потом
  if (!backupDue(s) || s.balanceSetup) return null;

  return (
    <section className="backup-nudge" aria-label="Напоминание о резервной копии">
      <span className="bn-icon" aria-hidden="true">
        <DatabaseBackup size={19} />
      </span>
      <div className="bn-text">
        <strong>Пора сделать резервную копию</strong>
        <span>
          Последняя — {backupAgo(s.backup?.lastAt)}.{' '}
          {sync.enabled
            ? 'Синхронизация спасёт при потере телефона, но не от случайного удаления — оно уйдёт на все устройства.'
            : 'Данные хранятся только на этом устройстве — файл спасёт их, если с ним что-то случится.'}
        </span>
      </div>
      <div className="bn-actions">
        <button
          type="button"
          className="bs-btn is-primary"
          onClick={async () => {
            const r = await downloadBackup();
            if (r !== 'cancelled') ui.toast('Резервная копия сохранена. Следующее напоминание — через неделю');
          }}
        >
          Скачать копию
        </button>
        <button
          type="button"
          className="bn-close"
          aria-label="Напомнить завтра"
          title="Напомнить завтра"
          onClick={async () => {
            await snoozeBackup(1);
            ui.toast('Напомню завтра');
          }}
        >
          <X size={17} />
        </button>
      </div>
    </section>
  );
}
