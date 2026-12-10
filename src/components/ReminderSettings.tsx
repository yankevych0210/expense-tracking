import { useState } from 'react';
import { CalendarPlus } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { updateSettings } from '../db/ops';
import { notificationsSupported, reminderSettings, requestNotifications } from '../lib/reminders';
import type { ReminderSettings as RS } from '../db/types';
import { exportToCalendar, useCalendarItems } from '../sheets/RemindersSheet';
import { Button, Field, SectionTitle, Segmented, Switch } from './ui';

const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export function ReminderSettingsCard() {
  const { data } = useApp();
  const r = reminderSettings(data.settings);
  const calendarItems = useCalendarItems();
  const [perm, setPerm] = useState(() => (notificationsSupported() ? Notification.permission : 'unsupported'));
  const set = (patch: Partial<RS>) => updateSettings({ reminders: { ...r, ...patch } });

  const notifyHint =
    perm === 'denied'
      ? 'Уведомления запрещены в настройках браузера/телефона для этого сайта.'
      : perm === 'unsupported'
        ? isIOS() && !isStandalone()
          ? 'На iPhone уведомления доступны только в приложении, установленном на экран «Домой».'
          : 'Этот браузер не поддерживает уведомления.'
        : 'Сводка о платежах при открытии приложения, не чаще раза в день.';

  return (
    <section className="card" id="reminders">
      <SectionTitle>Напоминания о платежах</SectionTitle>

      <div className="form">
        <Field label="Напоминать" group>
          <Segmented
            value={String(r.daysBefore)}
            onChange={v => set({ daysBefore: Number(v) })}
            options={[
              { value: '0', label: 'В день' },
              { value: '1', label: 'За 1 день' },
              { value: '2', label: 'За 2' },
              { value: '3', label: 'За 3' }
            ]}
          />
        </Field>

        <div className="form-row">
          <Field label="Время в календаре" className="grow">
            <input className="input" type="time" value={r.time} onChange={e => e.target.value && set({ time: e.target.value })} />
          </Field>
          <Button variant="soft" size="md" className="field-side-btn" onClick={() => exportToCalendar(calendarItems, r)}>
            <CalendarPlus size={17} /> В календарь ({calendarItems.length})
          </Button>
        </div>
        <p className="field-hint">
          Календарь телефона напомнит, даже когда Копилка закрыта. После изменения плана добавьте сроки ещё раз — события с теми же статьями
          обновятся (в некоторых календарях могут задвоиться).
        </p>

        <Switch
          checked={r.notify && perm === 'granted'}
          onChange={async on => {
            if (!on) return set({ notify: false });
            const p = await requestNotifications();
            setPerm(p);
            if (p === 'granted') {
              await set({ notify: true });
              ui.toast('Уведомления включены');
            } else if (p === 'denied') ui.toast('Разрешение не выдано');
            else ui.toast(notifyHint);
          }}
          label="Уведомление при открытии"
          hint={notifyHint}
        />
        <Switch checked={r.badge} onChange={badge => set({ badge })} label="Число на иконке приложения" hint="Сколько платежей просрочено или на сегодня" />
      </div>
    </section>
  );
}
