import { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, BarChart3, BellRing, CalendarClock, ChevronRight, Info, Send, Wallet } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { fmt } from '../lib/money';
import { fmtLong, fmtShort, plural } from '../lib/dates';
import { summaryText, shareOrCopy } from '../lib/share';
import { Button, Empty, Money, Progress, SectionTitle } from '../components/ui';
import { PlanRow, TxRow } from '../components/rows';
import { totalsText } from '../lib/reminders';
import { QuickBar } from '../components/QuickBar';
import { BalanceSetupCard } from '../components/BalanceSetup';
import { BackupReminder } from '../components/BackupReminder';
import type { CategoryBreakdown } from '../lib/calc';
import { CategoryIcon } from '../lib/icons';
import { Tip } from '../components/Tip';
import { GoalsOverview } from '../components/Goals';
import { ForecastCard } from '../components/Forecast';
import { useAvailable } from '../sheets/AvailableSheet';

export function Overview() {
  const { data, summary: s, due } = useApp();
  const now = useAvailable();
  const catMap = useMemo(() => new Map(data.categories.map(c => [c.id, c])), [data.categories]);
  const accMap = useMemo(() => new Map(data.accounts.map(a => [a.id, a])), [data.accounts]);

  if (!s) {
    return (
      <Empty
        icon={<CalendarClock size={28} />}
        title="Нет бюджетного периода"
        text="Создайте период — месяц или любой диапазон дат, — чтобы планировать доходы и расходы."
        action={<Button variant="primary" onClick={() => ui.open({ type: 'period' })}>Создать период</Button>}
      />
    );
  }

  const recent = [...data.transactions].sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1)).slice(0, 6);
  const attention = [...s.overdue, ...s.upcoming].slice(0, 6);
  const attentionMore = s.overdue.length + s.upcoming.length - attention.length;
  const negative = s.free < 0;

  return (
    <div className="overview">
      {due.urgentCount > 0 && (
        <button type="button" className={`due-banner${due.overdue.length ? ' is-overdue' : ''}`} onClick={() => ui.open({ type: 'reminders' })}>
          <BellRing size={18} />
          <span className="due-text">
            <strong>
              {due.overdue.length ? `Просрочено: ${due.overdue.length}` : `Сегодня: ${due.today.length} ${plural(due.today.length, 'платёж', 'платежа', 'платежей')}`}
            </strong>
            {due.overdue.length > 0 && due.today.length > 0 && <> · сегодня {due.today.length}</>}
            <span className="due-sum">{totalsText([...due.overdue, ...due.today])}</span>
          </span>
          <ChevronRight size={17} />
        </button>
      )}
      <BalanceSetupCard />
      <BackupReminder />
      <section className={`hero${negative ? ' is-negative' : ''}`}>
        <div className="hero-top">
          <button type="button" className="hero-label hero-help" onClick={() => ui.open({ type: 'free' })} aria-label="Как считается «Свободно»">
            {s.daysLeft > 0 ? `Свободно до ${fmtLong(s.period.end, false)}` : 'Итог периода'}
            <Info size={14} />
          </button>
          <button type="button" className="hero-share" onClick={async () => ui.toast((await shareOrCopy(summaryText(s))) === 'copied' ? 'Сводка скопирована' : 'Готово')}>
            <Send size={15} /> Сводка
          </button>
        </div>
        <div className="hero-value">{fmt(s.free)}</div>
        <div className="hero-sub">
          {negative ? (
            <>Не хватает {fmt(-s.free)} — пересмотрите план</>
          ) : s.daysLeft > 0 ? (
            <>
              ≈ <strong>{fmt(s.perDay)}</strong> в день · {s.daysLeft} {plural(s.daysLeft, 'день', 'дня', 'дней')}
            </>
          ) : (
            'Период завершён'
          )}
        </div>
        {now && (
          <button type="button" className={`hero-now${now.available < 0 ? ' is-short' : ''}`} onClick={() => ui.open({ type: 'available' })}>
            <span className="hn-main">
              <span className="hn-label">Свободно прямо сейчас</span>
              <span className="hn-sub">
                {now.available < 0
                  ? `не хватает на платежи до ${now.until ? fmtShort(now.until) : 'зарплаты'}`
                  : now.mustPay > 0.5 && now.until
                    ? `${fmt(now.mustPay)} — на платежи до ${fmtShort(now.until)}`
                    : 'все ближайшие платежи покрыты'}
              </span>
            </span>
            <span className="hn-value">{fmt(now.available)}</span>
            <ChevronRight size={16} className="hn-chev" />
          </button>
        )}
        <div className="hero-stats">
          <button type="button" className="hero-stat" onClick={() => ui.setTab('accounts')}>
            <span className="hs-label">
              <Wallet size={13} /> На счетах
            </span>
            <span className="hs-value">{fmt(s.cashNow)}</span>
          </button>
          <span className="hero-op" aria-hidden="true">+</span>
          <button type="button" className="hero-stat" onClick={() => ui.setTab('plan')}>
            <span className="hs-label">
              <ArrowDownLeft size={13} /> Ещё придёт
            </span>
            <span className="hs-value">{fmt(s.toReceive)}</span>
          </button>
          <span className="hero-op" aria-hidden="true">−</span>
          <button type="button" className="hero-stat" onClick={() => ui.setTab('plan')}>
            <span className="hs-label">
              <ArrowUpRight size={13} /> К оплате
            </span>
            <span className="hs-value">{fmt(s.toPay)}</span>
          </button>
        </div>
      </section>

      <Tip id="overview" title="Главное число — «Свободно»">
        Сколько можно потратить до конца периода, не трогая запланированное: на счетах + ещё придёт − к оплате. Записывайте траты кнопкой «+» —
        число обновится само. Нажмите на «Свободно», чтобы увидеть расчёт.
      </Tip>

      <QuickBar />

      <div className="ov-grid">
        <div className="ov-col">
          <ForecastCard />
          <section className="card">
            <div className="kpi-pair">
              <div className="kpi">
                <div className="kpi-head">
                  <span>Доходы</span>
                  <span className="kpi-pct">{pct(s.gotIncome, s.planIncome)}</span>
                </div>
                <div className="kpi-value">
                  <Money value={s.gotIncome} /> <span className="kpi-of">из {fmt(s.planIncome)}</span>
                </div>
                <Progress value={s.planIncome ? s.gotIncome / s.planIncome : 0} tone="pos" />
              </div>
              <div className="kpi">
                <div className="kpi-head">
                  <span>Расходы по плану</span>
                  <span className="kpi-pct">{pct(s.paidExpense, s.planExpense)}</span>
                </div>
                <div className="kpi-value">
                  <Money value={s.paidExpense} /> <span className="kpi-of">из {fmt(s.planExpense)}</span>
                </div>
                <Progress value={s.planExpense ? s.paidExpense / s.planExpense : 0} />
              </div>
            </div>
            <div className="kpi-foot">
              <span>
                Выполнено {s.doneCount} из {s.totalCount} {plural(s.totalCount, 'статьи', 'статей', 'статей')}
              </span>
              {s.unplannedExpense > 0 && (
                <span className="kpi-unplanned">
                  Вне плана: <strong>{fmt(s.unplannedExpense)}</strong>
                </span>
              )}
            </div>
            {data.periods.length > 1 && (
              <button type="button" className="link-btn kpi-compare" onClick={() => ui.open({ type: 'compare' })}>
                <BarChart3 size={15} /> Сравнить с прошлыми периодами <ChevronRight size={15} />
              </button>
            )}
          </section>

          <section className="card">
            <SectionTitle
              action={
                <button type="button" className="link-btn" onClick={() => ui.setTab('plan')}>
                  Весь план <ChevronRight size={15} />
                </button>
              }
            >
              {s.overdue.length ? 'Требует внимания' : 'Ближайшие платежи'}
            </SectionTitle>
            {attention.length === 0 ? (
              <div className="soft-empty">Нет открытых статей со сроком — всё под контролем</div>
            ) : (
              <div className="rows">
                {attention.map(v => (
                  <PlanRow key={v.item.id} v={v} category={catMap.get(v.item.categoryId ?? '')} showCategory />
                ))}
              </div>
            )}
            {attentionMore > 0 && (
              <button type="button" className="more-btn" onClick={() => ui.setTab('plan')}>
                Ещё {attentionMore} {plural(attentionMore, 'статья', 'статьи', 'статей')} со сроком
              </button>
            )}
          </section>

          {s.limits.length > 0 && (
            <section className="card">
              <SectionTitle>Лимиты на период</SectionTitle>
              <div className="limits">
                {s.limits.map(l => {
                  const r = l.spent / l.limit;
                  return (
                    <div key={l.category.id} className="limit">
                      <div className="limit-head">
                        <span className="inline-cat">
                          <CategoryIcon category={l.category} size={15} className="inline-cat-icon" /> {l.category.name}
                        </span>
                        <span className={r > 1 ? 'tone-neg' : ''}>
                          {fmt(l.spent)} <span className="muted">/ {fmt(l.limit)}</span>
                        </span>
                      </div>
                      <Progress value={r} tone={r > 1 ? 'neg' : r > 0.85 ? 'warn' : 'brand'} thin />
                      <div className="limit-foot">{r > 1 ? `Перерасход ${fmt(l.spent - l.limit)}` : `Осталось ${fmt(l.limit - l.spent)}`}</div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <GoalsOverview />
        </div>

        <div className="ov-col">
          <section className="card">
            <SectionTitle>Расходы по категориям</SectionTitle>
            <Breakdown items={s.breakdown} />
          </section>

          <section className="card">
            <SectionTitle
              action={
                <button type="button" className="link-btn" onClick={() => ui.setTab('transactions')}>
                  Все <ChevronRight size={15} />
                </button>
              }
            >
              Последние операции
            </SectionTitle>
            {recent.length === 0 ? (
              <div className="soft-empty">
                Операций пока нет. Отметьте статью плана или нажмите «+», чтобы записать трату.
              </div>
            ) : (
              <div className="rows">
                {recent.map(t => (
                  <TxRow key={t.id} tx={t} category={catMap.get(t.categoryId ?? '')} account={accMap.get(t.accountId)} toAccount={accMap.get(t.toAccountId ?? '')} />
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '—');

/** Горизонтальные полосы: сплошная часть — уже потрачено, светлая — ещё запланировано */
function Breakdown({ items }: { items: CategoryBreakdown[] }) {
  const [showAll, setShowAll] = useState(false);
  const rows = items.filter(b => b.fact + b.plan > 0.5);
  if (rows.length === 0) return <div className="soft-empty">Пока нечего показать</div>;

  const LIMIT = 6;
  let visible = rows;
  if (!showAll && rows.length > LIMIT + 1) {
    const rest = rows.slice(LIMIT);
    visible = [
      ...rows.slice(0, LIMIT),
      {
        categoryId: '_rest',
        category: undefined,
        fact: rest.reduce((s, r) => s + r.fact, 0),
        plan: rest.reduce((s, r) => s + r.plan, 0)
      }
    ];
  }
  const max = Math.max(...visible.map(r => r.fact + r.plan));

  return (
    <div className="breakdown">
      <div className="bd-legend" aria-hidden="true">
        <span>
          <i className="sw sw-fact" /> Потрачено
        </span>
        <span>
          <i className="sw sw-plan" /> Ещё по плану
        </span>
      </div>
      {visible.map(r => {
        const isRest = r.categoryId === '_rest';
        const name = isRest ? `Остальные (${rows.length - LIMIT})` : r.category ? r.category.name : 'Без категории';
        const color = r.category?.color ?? '#8d9894';
        const label = `${name}: потрачено ${fmt(r.fact)}, ещё по плану ${fmt(r.plan)}`;
        return (
          <div
            key={r.categoryId}
            className={`bd-row${isRest ? ' is-rest' : ''}`}
            title={label}
            aria-label={label}
            onClick={isRest ? () => setShowAll(true) : undefined}
          >
            <div className="bd-head">
              <span className="bd-name">{name}</span>
              <span className="bd-val">{fmt(r.fact + r.plan)}</span>
            </div>
            <div className="bd-track">
              {r.fact > 0 && <span className="bd-fact" style={{ width: `${(r.fact / max) * 100}%`, background: color }} />}
              {r.plan > 0 && <span className="bd-plan" style={{ width: `${(r.plan / max) * 100}%`, background: color }} />}
            </div>
          </div>
        );
      })}
      <p className="bd-note">
        <Info size={13} /> Включает плановые статьи и внеплановые траты периода
      </p>
    </div>
  );
}
