import { Check, ChevronRight, Plus, Target } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { goalViews, type GoalView } from '../lib/calc';
import { fmt } from '../lib/money';
import { fmtShort } from '../lib/dates';
import { Button, CatBadge, Progress, SectionTitle } from './ui';

/** Пополнить цель: привязанную — переводом на её счёт, остальные — отметкой */
export function topUpGoal(v: GoalView, defaultAccountId?: string) {
  if (v.account) {
    const from = defaultAccountId && defaultAccountId !== v.account.id ? defaultAccountId : undefined;
    ui.open({ type: 'tx', preset: { kind: 'transfer', toAccountId: v.account.id, ...(from ? { accountId: from } : {}) } });
  } else ui.open({ type: 'goalMoney', goal: v.goal, mode: 'add' });
}

function goalNote(v: GoalView) {
  const c = v.goal.currency;
  if (v.reached) return 'Цель достигнута';
  if (v.overdue) return `Срок прошёл · осталось ${fmt(v.left, c)}`;
  if (v.monthly !== undefined && v.goal.deadline) return `≈ ${fmt(Math.ceil(v.monthly), c)} в месяц · до ${fmtShort(v.goal.deadline)}`;
  return `Осталось ${fmt(v.left, c)}`;
}

export function GoalRow({ v, compact }: { v: GoalView; compact?: boolean }) {
  const { data } = useApp();
  const { goal } = v;
  const pct = Math.floor(Math.min(1, v.ratio) * 100);
  return (
    <div className={`goal${v.reached ? ' is-reached' : ''}${compact ? ' goal-compact' : ''}`} style={{ '--c': goal.color } as React.CSSProperties}>
      <button type="button" className="goal-main" onClick={() => ui.open({ type: 'goal', goal })} aria-label={`Цель «${goal.name}»: ${pct}%`}>
        <CatBadge iconKey={goal.icon} color={goal.color} size={compact ? 36 : 42} />
        <span className="goal-body">
          <span className="goal-head">
            <span className="goal-name">{goal.name}</span>
            <span className="goal-pct">{v.reached ? <Check size={15} strokeWidth={2.6} /> : `${pct}%`}</span>
          </span>
          <span className="goal-amounts">
            <strong>{fmt(v.saved, goal.currency)}</strong> из {fmt(goal.target, goal.currency)}
            {v.account && !compact && <span className="goal-acc"> · {v.account.name}</span>}
          </span>
        </span>
      </button>
      <Progress value={v.ratio} color={goal.color} thin={compact} />
      <div className="goal-foot">
        <span className={v.overdue ? 'tone-warn' : v.reached ? 'goal-done' : ''}>{goalNote(v)}</span>
        {!compact && !v.reached && (
          <button type="button" className="link-btn" onClick={() => topUpGoal(v, data.settings.defaultAccountId)}>
            <Plus size={15} /> {v.account ? 'Перевести' : 'Отложить'}
          </button>
        )}
      </div>
    </div>
  );
}

/** Раздел «Цели накопления» на вкладке «Счета» */
export function GoalsSection() {
  const { data } = useApp();
  const views = goalViews(data);
  const total = views.length;
  const reached = views.filter(v => v.reached).length;
  return (
    <section className="card goals-card">
      <SectionTitle
        action={
          <button type="button" className="link-btn" onClick={() => ui.open({ type: 'goal' })}>
            <Plus size={15} /> Добавить
          </button>
        }
      >
        Цели накопления
      </SectionTitle>
      {total === 0 ? (
        <div className="goals-empty">
          <span className="goals-empty-icon" aria-hidden="true">
            <Target size={22} />
          </span>
          <p>Отпуск, ноутбук, подушка безопасности — задайте сумму и срок, и приложение подскажет, сколько откладывать в месяц.</p>
          <Button variant="soft" size="sm" onClick={() => ui.open({ type: 'goal' })}>
            <Plus size={15} /> Создать цель
          </Button>
        </div>
      ) : (
        <>
          {total > 1 && (
            <div className="inst-summary">
              <span>
                Достигнуто: <strong>{reached} из {total}</strong>
              </span>
            </div>
          )}
          <div className="goals">
            {views.map(v => (
              <GoalRow key={v.goal.id} v={v} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/** Карточка на «Обзоре»: до трёх незавершённых целей */
export function GoalsOverview() {
  const { data } = useApp();
  const views = goalViews(data);
  if (!views.length) return null;
  const open = views.filter(v => !v.reached);
  const shown = (open.length ? open : views).slice(0, 3);
  return (
    <section className="card">
      <SectionTitle
        action={
          <button type="button" className="link-btn" onClick={() => ui.setTab('accounts')}>
            Все <ChevronRight size={15} />
          </button>
        }
      >
        Цели
      </SectionTitle>
      <div className="goals">
        {shown.map(v => (
          <GoalRow key={v.goal.id} v={v} compact />
        ))}
      </div>
      {open.length === 0 && <div className="limit-foot">Все цели достигнуты — можно поставить новую.</div>}
      {shown.length < views.length && (
        <div className="limit-foot">И ещё {views.length - shown.length} — на вкладке «Счета»</div>
      )}
    </section>
  );
}

