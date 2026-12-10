import { useMemo } from 'react';
import { BellRing, CalendarPlus, Settings2 } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { groupTxByPlan, viewPlanItem } from '../lib/calc';
import { buildICS, deliverICS, reminderSettings, totalsText, type DueItem } from '../lib/reminders';
import { today } from '../lib/dates';
import { Button, Empty, Sheet } from '../components/ui';
import { PlanRow } from '../components/rows';

/** Все открытые статьи со сроком от сегодня и дальше — для выгрузки в календарь */
export function useCalendarItems() {
  const { data } = useApp();
  return useMemo(() => {
    const txByPlan = groupTxByPlan(data.transactions);
    const t = today();
    return data.planItems
      .filter(i => (i.status === 'planned' || i.status === 'partial') && i.dueDate && i.dueDate >= t)
      .map(i => ({ item: i, amount: viewPlanItem(i, txByPlan, data.settings.rates).remainingBase }));
  }, [data]);
}

export async function exportToCalendar(items: { item: DueItem['item']; amount: number }[], r: ReturnType<typeof reminderSettings>, name = 'kopilka-platezhi.ics') {
  if (!items.length) {
    ui.toast('Нет будущих платежей со сроком');
    return;
  }
  const res = await deliverICS(buildICS(items, r), name);
  if (res === 'downloaded') ui.toast('Файл календаря скачан — откройте его, чтобы добавить события');
}

export function RemindersSheet() {
  const { data, due } = useApp();
  const r = reminderSettings(data.settings);
  const calendarItems = useCalendarItems();
  const txByPlan = useMemo(() => groupTxByPlan(data.transactions), [data.transactions]);
  const catMap = useMemo(() => new Map(data.categories.map(c => [c.id, c])), [data.categories]);

  const section = (title: string, list: DueItem[], tone?: 'neg') =>
    list.length > 0 && (
      <section className="rem-section">
        <header className={`rem-head${tone ? ' tone-neg' : ''}`}>
          <span>{title}</span>
          <span className="rem-sum">{totalsText(list)}</span>
        </header>
        <div className="rows">
          {list.map(d => (
            <PlanRow key={d.item.id} v={viewPlanItem(d.item, txByPlan, data.settings.rates)} category={catMap.get(d.item.categoryId ?? '')} showCategory />
          ))}
        </div>
      </section>
    );

  return (
    <Sheet
      open
      onClose={ui.close}
      title="Напоминания"
      footer={
        <>
          <Button
            size="lg"
            aria-label="Настройки напоминаний"
            onClick={() => {
              ui.close();
              ui.setTab('settings');
              setTimeout(() => document.getElementById('reminders')?.scrollIntoView({ behavior: 'smooth' }), 120);
            }}
          >
            <Settings2 size={18} />
          </Button>
          <Button variant="primary" size="lg" block onClick={() => exportToCalendar(calendarItems, r)}>
            <CalendarPlus size={18} /> В календарь ({calendarItems.length})
          </Button>
        </>
      }
    >
      {due.all.length === 0 ? (
        <Empty
          icon={<BellRing size={28} />}
          title="Срочных платежей нет"
          text={r.daysBefore > 0 ? `Здесь появятся статьи со сроком в ближайшие ${r.daysBefore} дн., сегодня и просроченные.` : 'Здесь появятся статьи со сроком на сегодня и просроченные.'}
        />
      ) : (
        <div className="rem">
          {section('Просрочено', due.overdue, 'neg')}
          {section('Сегодня', due.today)}
          {section(r.daysBefore === 1 ? 'Завтра' : `В ближайшие ${r.daysBefore} дн.`, due.soon)}
        </div>
      )}
      <p className="rem-note">
        Чтобы напоминания приходили, даже когда приложение закрыто, добавьте сроки в календарь телефона — будильник сработает в {r.time}
        {r.daysBefore > 0 ? ` в день платежа и за ${r.daysBefore} ${r.daysBefore === 1 ? 'день' : 'дня'} до него.` : ' в день платежа.'}
      </p>
    </Sheet>
  );
}
