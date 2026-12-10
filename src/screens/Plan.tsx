import { useMemo, useState } from 'react';
import { Check, ChevronDown, Copy, GripVertical, ListPlus, Plus, BarChart3 } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { fmt } from '../lib/money';
import { addDays, fmtLong, today } from '../lib/dates';
import type { PlanItemView } from '../lib/calc';
import type { Kind } from '../db/types';
import { Button, CatBadge, Chip, Empty, Progress, Segmented } from '../components/ui';
import { PlanRow } from '../components/rows';
import { Tip } from '../components/Tip';
import { SortableList } from '../components/Sortable';
import { reorderPlanItems } from '../db/ops';

type Group = 'category' | 'date' | 'manual';
type Status = 'all' | 'open' | 'done';

const PREFS_KEY = 'kopilka.plan.prefs';
const loadPrefs = (): { kind: Kind; group: Group; status: Status; collapsed: string[] } => {
  try {
    return { kind: 'expense', group: 'category', status: 'all', collapsed: [], ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') };
  } catch {
    return { kind: 'expense', group: 'category', status: 'all', collapsed: [] };
  }
};

export function Plan() {
  const { data, summary: s, period } = useApp();
  const [prefs, setPrefsState] = useState(loadPrefs);
  const setPrefs = (p: Partial<typeof prefs>) => {
    const next = { ...prefs, ...p };
    setPrefsState(next);
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  };
  const catMap = useMemo(() => new Map(data.categories.map(c => [c.id, c])), [data.categories]);
  const accMap = useMemo(() => new Map(data.accounts.map(a => [a.id, a])), [data.accounts]);

  if (!s || !period) {
    return (
      <Empty
        icon={<ListPlus size={28} />}
        title="Нет периода"
        text="Создайте бюджетный период, чтобы составить план."
        action={<Button variant="primary" onClick={() => ui.open({ type: 'period' })}>Создать период</Button>}
      />
    );
  }

  const list = prefs.kind === 'expense' ? s.expenses : s.incomes;
  const filtered = list.filter(v => {
    const closed = v.item.status === 'done' || v.item.status === 'skipped';
    return prefs.status === 'all' || (prefs.status === 'open' ? !closed : closed);
  });
  const isExp = prefs.kind === 'expense';
  const total = isExp ? s.planExpense : s.planIncome;
  const doneSum = isExp ? s.paidExpense : s.gotIncome;
  const left = isExp ? s.toPay : s.toReceive;
  const openCount = list.filter(v => v.item.status === 'planned' || v.item.status === 'partial').length;

  const groups = prefs.group === 'category' ? groupByCategory(filtered) : prefs.group === 'date' ? groupByDate(filtered) : [];
  const prevPeriod = [...data.periods].filter(p => p.start < period.start).sort((a, b) => (a.start < b.start ? 1 : -1))[0];

  return (
    <div className="plan">
      <div className="plan-toolbar">
        <Segmented
          value={prefs.kind}
          onChange={kind => setPrefs({ kind })}
          ariaLabel="Тип статей"
          options={[
            { value: 'expense', label: `Расходы · ${s.expenses.length}` },
            { value: 'income', label: `Доходы · ${s.incomes.length}` }
          ]}
        />
      </div>

      <section className="card plan-summary">
        <div className="ps-row">
          <div>
            <div className="ps-label">{isExp ? 'Оплачено' : 'Получено'}</div>
            <div className="ps-value">{fmt(doneSum)}</div>
          </div>
          <div>
            <div className="ps-label">{isExp ? 'Осталось' : 'Ещё придёт'}</div>
            <div className={`ps-value ${isExp ? 'tone-warn' : 'tone-pos'}`}>{fmt(left)}</div>
          </div>
          <div>
            <div className="ps-label">Всего по плану</div>
            <div className="ps-value muted-strong">{fmt(total)}</div>
          </div>
        </div>
        <Progress value={total ? doneSum / total : 0} tone={isExp ? 'brand' : 'pos'} />
        <div className="ps-foot">
          <span>{openCount ? `Открыто ${openCount} из ${list.length}` : list.length ? 'Все статьи закрыты' : 'Статей пока нет'}</span>
          {data.periods.length > 1 && (
            <button type="button" className="link-btn" onClick={() => ui.open({ type: 'compare' })}>
              <BarChart3 size={15} /> По месяцам
            </button>
          )}
        </div>
      </section>

      <div className="filters">
        <div className="chips">
          <Chip active={prefs.status === 'all'} onClick={() => setPrefs({ status: 'all' })}>Все</Chip>
          <Chip active={prefs.status === 'open'} onClick={() => setPrefs({ status: 'open' })}>Открытые</Chip>
          <Chip active={prefs.status === 'done'} onClick={() => setPrefs({ status: 'done' })}>Закрытые</Chip>
        </div>
        <Segmented
          size="sm"
          value={prefs.group}
          onChange={group => setPrefs({ group })}
          ariaLabel="Группировка"
          options={[
            { value: 'category', label: 'Категории' },
            { value: 'date', label: 'Сроки' },
            { value: 'manual', label: 'Свой' }
          ]}
        />
      </div>

      {list.length > 0 && (
        <Tip id="plan" title="План — ваш чек-лист на период" touch="Смахните строку вправо — оплачено, влево — изменить или удалить.">
          Отметьте кружок, когда заплатили: сумма спишется со счёта, а «Свободно» не изменится — она уже была учтена в плане. Регулярные статьи
          сами переносятся в следующий период.
        </Tip>
      )}
      {list.length > 0 && prefs.group === 'manual' && (
        <Tip id="sort" title="Свой порядок" icon={<GripVertical size={18} />}>
          Тяните статью за ручку справа, чтобы расставить как удобно. На компьютере можно ещё стрелками ↑↓, выбрав ручку.
        </Tip>
      )}

      {list.length === 0 ? (
        <Empty
          icon={<ListPlus size={28} />}
          title={isExp ? 'Расходов в плане нет' : 'Доходов в плане нет'}
          text="Добавьте статьи — обязательные платежи, покупки, ожидаемые поступления."
          action={
            <div className="empty-actions">
              <Button variant="primary" onClick={() => ui.open({ type: 'plan', preset: { kind: prefs.kind } })}>
                <Plus size={17} /> Добавить статью
              </Button>
              {prevPeriod && (
                <Button onClick={() => ui.open({ type: 'periods' })}>
                  <Copy size={16} /> Перенести из «{prevPeriod.name}»
                </Button>
              )}
            </div>
          }
        />
      ) : prefs.group === 'manual' ? (
        filtered.length === 0 ? (
          <div className="soft-empty card">Нет статей по выбранному фильтру</div>
        ) : (
          <section className="card group group-manual" aria-label="Статьи в своём порядке">
            <SortableList
              className="rows"
              items={filtered}
              getId={v => v.item.id}
              onReorder={(ids, moved) => reorderPlanItems(period.id, prefs.kind, ids, moved)}
              render={(v, handle) => (
                <PlanRow
                  v={v}
                  category={catMap.get(v.item.categoryId ?? '')}
                  account={accMap.get(v.item.accountId ?? '')}
                  showCategory
                  handle={handle}
                />
              )}
            />
          </section>
        )
      ) : groups.length === 0 ? (
        <div className="soft-empty card">Нет статей по выбранному фильтру</div>
      ) : (
        <div className="groups">
          {groups.map(g => {
            const collapsed = prefs.collapsed.includes(g.key);
            const cat = prefs.group === 'category' ? catMap.get(g.key) : undefined;
            const gLeft = g.items.reduce((s2, v) => s2 + v.remainingBase, 0);
            const gTotal = g.items.reduce((s2, v) => s2 + (v.item.status === 'skipped' ? 0 : v.plannedBase), 0);
            return (
              <section key={g.key} className={`card group${g.tone ? ' group-' + g.tone : ''}`}>
                <button
                  type="button"
                  className="group-head"
                  aria-expanded={!collapsed}
                  onClick={() =>
                    setPrefs({ collapsed: collapsed ? prefs.collapsed.filter(k => k !== g.key) : [...prefs.collapsed, g.key] })
                  }
                >
                  {prefs.group === 'category' && <CatBadge category={cat} color={cat?.color} size={32} />}
                  <span className="group-title">
                    <span>{prefs.group === 'category' ? cat?.name ?? 'Без категории' : g.label}</span>
                    <span className="group-sub">
                      {g.items.length} · {fmt(gTotal)}
                    </span>
                  </span>
                  {gLeft > 0.5 ? (
                    <span className={`badge ${isExp ? 'badge-warn' : 'badge-pos'}`}>{fmt(gLeft)}</span>
                  ) : (
                    <span className="badge badge-done">
                      <Check size={13} strokeWidth={2.6} /> готово
                    </span>
                  )}
                  <ChevronDown size={18} className={`chev${collapsed ? ' is-collapsed' : ''}`} />
                </button>
                {!collapsed && (
                  <div className="rows">
                    {g.items.map(v => (
                      <PlanRow
                        key={v.item.id}
                        v={v}
                        category={catMap.get(v.item.categoryId ?? '')}
                        account={accMap.get(v.item.accountId ?? '')}
                        showCategory={prefs.group === 'date'}
                      />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {list.length > 0 && (
        <button type="button" className="add-row" onClick={() => ui.open({ type: 'plan', preset: { kind: prefs.kind } })}>
          <Plus size={18} /> {isExp ? 'Добавить расход в план' : 'Добавить доход в план'}
        </button>
      )}
    </div>
  );
}

interface G {
  key: string;
  label: string;
  items: PlanItemView[];
  tone?: 'neg';
}

function groupByCategory(items: PlanItemView[]): G[] {
  const m = new Map<string, G>();
  for (const v of items) {
    const key = v.item.categoryId ?? '_none';
    if (!m.has(key)) m.set(key, { key, label: '', items: [] });
    m.get(key)!.items.push(v);
  }
  // Открытые наверх, внутри — по сроку
  for (const g of m.values()) g.items.sort(byOpenThenDue);
  return [...m.values()].sort((a, b) => sumLeft(b) - sumLeft(a) || b.items.length - a.items.length);
}

function groupByDate(items: PlanItemView[]): G[] {
  const t = today();
  const week = addDays(t, 7);
  const buckets: G[] = [
    { key: 'd_overdue', label: 'Просрочено', items: [], tone: 'neg' },
    { key: 'd_today', label: 'Сегодня', items: [] },
    { key: 'd_week', label: 'Ближайшие 7 дней', items: [] },
    { key: 'd_later', label: 'Позже', items: [] },
    { key: 'd_nodate', label: 'Без срока', items: [] },
    { key: 'd_closed', label: 'Закрытые', items: [] }
  ];
  const [overdue, tday, wk, later, nodate, closed] = buckets;
  for (const v of items) {
    const d = v.item.dueDate;
    if (v.item.status === 'done' || v.item.status === 'skipped') closed.items.push(v);
    else if (!d) nodate.items.push(v);
    else if (d < t) overdue.items.push(v);
    else if (d === t) tday.items.push(v);
    else if (d <= week) wk.items.push(v);
    else later.items.push(v);
  }
  for (const b of buckets) b.items.sort(byOpenThenDue);
  later.label = later.items.length ? `Позже · до ${fmtLong(later.items[later.items.length - 1].item.dueDate!, false)}` : 'Позже';
  return buckets.filter(b => b.items.length);
}

const isClosed = (v: PlanItemView) => v.item.status === 'done' || v.item.status === 'skipped';
const byOpenThenDue = (a: PlanItemView, b: PlanItemView) =>
  Number(isClosed(a)) - Number(isClosed(b)) || (a.item.dueDate ?? '9999').localeCompare(b.item.dueDate ?? '9999') || a.item.order - b.item.order;
const sumLeft = (g: G) => g.items.reduce((s, v) => s + v.remainingBase, 0) + g.items.reduce((s, v) => s + v.plannedBase, 0) * 0.0001;
