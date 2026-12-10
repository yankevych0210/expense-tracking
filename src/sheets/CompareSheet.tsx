import { useMemo, useState } from 'react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { fmt } from '../lib/money';
import { categoryRows, compareStats, periodShort, type PeriodStats } from '../lib/compare';
import { CategoryIcon } from '../lib/icons';
import { Segmented, Sheet } from '../components/ui';

type Metric = 'expense' | 'income' | 'net';

const pctDiff = (a: number, b: number) => (b > 0.5 ? Math.round(((a - b) / b) * 100) : null);
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(n))}`;
const signedPct = (p: number | null) => (p === null ? '' : `${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p)}%`);

/** Сравнение периодов: план и факт по месяцам */
export function CompareSheet() {
  const { data, period } = useApp();
  const stats = useMemo(() => compareStats(data), [data]);
  const [metric, setMetric] = useState<Metric>('expense');
  const [selId, setSelId] = useState(() => (stats.some(s => s.period.id === period?.id) ? period!.id : stats[stats.length - 1]?.period.id));
  const selIdx = Math.max(0, stats.findIndex(s => s.period.id === selId));
  const sel = stats[selIdx];
  const prev = selIdx > 0 ? stats[selIdx - 1] : undefined;
  const cats = useMemo(() => (sel ? categoryRows(sel.period, prev?.period, data) : []), [sel, prev, data]);

  if (!sel) return null;

  return (
    <Sheet open onClose={ui.close} size="lg" title="План и факт по периодам">
      <div className="compare">
        <Segmented
          value={metric}
          onChange={setMetric}
          ariaLabel="Показатель"
          options={[
            { value: 'expense', label: 'Расходы' },
            { value: 'income', label: 'Доходы' },
            { value: 'net', label: 'Итог' }
          ]}
        />
        <CompareChart stats={stats} metric={metric} selected={selIdx} onSelect={i => setSelId(stats[i].period.id)} />
        <PeriodDetail s={sel} prev={prev} />

        <section className="cmp-section">
          <h4>
            Расходы по категориям · {sel.period.name}
            {prev && <span className="cmp-h-sub"> · изменение к «{prev.period.name}»</span>}
          </h4>
          {cats.length === 0 ? (
            <div className="soft-empty">Расходов в этом периоде нет</div>
          ) : (
            <div className="cmp-table cmp-cats" role="table" aria-label="Расходы по категориям">
              <div className="cmp-tr cmp-th" role="row">
                <span role="columnheader">Категория</span>
                <span role="columnheader">План</span>
                <span role="columnheader">Факт</span>
                {prev && <span role="columnheader">Изм.</span>}
              </div>
              {cats.map(r => {
                const over = r.plan > 0.5 && r.fact > r.plan + 0.5;
                const d = r.prev !== undefined ? pctDiff(r.fact, r.prev) : null;
                return (
                  <div key={r.categoryId} className="cmp-tr" role="row">
                    <span role="cell" className="cmp-cat">
                      {r.category ? <CategoryIcon category={r.category} size={15} className="inline-cat-icon" /> : null}
                      {r.category?.name ?? 'Без категории'}
                    </span>
                    <span role="cell" className="cmp-num muted">{r.plan > 0.5 ? fmt(r.plan) : '—'}</span>
                    <span role="cell" className={`cmp-num${over ? ' tone-neg' : ''}`}>{fmt(r.fact)}</span>
                    {prev && (
                      <span role="cell" className={`cmp-num cmp-delta${d !== null && d > 0 ? ' is-up' : d !== null && d < 0 ? ' is-down' : ''}`}>
                        {d === null ? (r.fact > 0.5 ? 'новое' : '—') : signedPct(d)}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="cmp-section">
          <h4>Все периоды</h4>
          <div className="cmp-table cmp-periods" role="table" aria-label="Периоды">
            <div className="cmp-tr cmp-th" role="row">
              <span role="columnheader">Период</span>
              <span role="columnheader">Доходы</span>
              <span role="columnheader">Расходы</span>
              <span role="columnheader">Итог</span>
            </div>
            {[...stats].reverse().map(s => (
              <button
                key={s.period.id}
                type="button"
                role="row"
                className={`cmp-tr cmp-row-btn${s.period.id === sel.period.id ? ' is-selected' : ''}`}
                onClick={() => setSelId(s.period.id)}
              >
                <span role="cell">
                  {s.period.name}
                  {s.ongoing && <span className="cmp-ongoing">идёт</span>}
                </span>
                <span role="cell" className="cmp-num">{fmt(s.factIncome)}</span>
                <span role="cell" className="cmp-num">{fmt(s.factExpense)}</span>
                <span role="cell" className={`cmp-num ${s.net >= 0 ? 'tone-pos' : 'tone-neg'}`}>{signed(s.net)}</span>
              </button>
            ))}
          </div>
        </section>
        <p className="field-hint">
          План — статьи периода (без пропущенных). Факт — операции в датах периода: оплаты статей и траты вне плана. В плане обычно только обязательные
          платежи, поэтому траты вне плана показаны отдельно, а не как перерасход.
        </p>
      </div>
    </Sheet>
  );
}

function PeriodDetail({ s, prev }: { s: PeriodStats; prev?: PeriodStats }) {
  const dPlanned = s.paidPlanned - s.planExpense;
  const dIncome = s.factIncome - s.planIncome;
  const vs = (a: number, b?: number) => {
    if (b === undefined) return null;
    const p = pctDiff(a, b);
    return p === null ? null : `${signedPct(p)} к прошлому периоду`;
  };
  const rows: { label: string; plan?: number; fact: number; note?: string | null; tone?: string; strong?: boolean }[] = [
    { label: 'Доходы', plan: s.planIncome, fact: s.factIncome, note: s.planIncome > 0.5 ? (Math.abs(dIncome) < 1 ? 'как в плане' : `${signed(dIncome)} к плану`) : null, tone: dIncome < -0.5 && !s.ongoing ? 'tone-warn' : '' },
    {
      label: 'Обязательные (по плану)',
      plan: s.planExpense,
      fact: s.paidPlanned,
      note: s.planExpense > 0.5 ? (s.ongoing && dPlanned < 0 ? `осталось ${fmt(-dPlanned)}` : Math.abs(dPlanned) < 1 ? 'как в плане' : `${signed(dPlanned)} к плану`) : null,
      tone: dPlanned > 0.5 ? 'tone-neg' : ''
    },
    { label: 'Вне плана', fact: s.unplanned, note: vs(s.unplanned, prev?.unplanned) },
    { label: 'Всего потрачено', fact: s.factExpense, note: vs(s.factExpense, prev?.factExpense), strong: true },
    { label: 'Итог периода', fact: s.net, tone: s.net >= 0 ? 'tone-pos' : 'tone-neg', strong: true, note: s.ongoing ? 'период ещё идёт' : s.net >= 0 ? 'отложено / осталось' : 'потрачено больше, чем пришло' }
  ];
  return (
    <section className="cmp-detail" aria-label={`Период ${s.period.name}`}>
      <div className="cmp-detail-head">
        <strong>{s.period.name}</strong>
        {s.ongoing && <span className="cmp-ongoing">идёт · прошло {Math.round(s.elapsed * 100)}%</span>}
      </div>
      <div className="cmp-table" role="table">
        <div className="cmp-tr cmp-th" role="row">
          <span role="columnheader" />
          <span role="columnheader">План</span>
          <span role="columnheader">Факт</span>
        </div>
        {rows.map(r => (
          <div key={r.label} className={`cmp-tr${r.strong ? ' is-strong' : ''}`} role="row">
            <span role="cell" className="cmp-label">
              {r.label}
              {r.note && <span className={`cmp-note ${r.tone ?? ''}`}>{r.note}</span>}
            </span>
            <span role="cell" className="cmp-num muted">{r.plan !== undefined ? fmt(r.plan) : ''}</span>
            <span role="cell" className={`cmp-num ${r.label === 'Итог периода' ? r.tone : ''}`}>{r.label === 'Итог периода' ? signed(r.fact) : fmt(r.fact)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function CompareChart({ stats, metric, selected, onSelect }: { stats: PeriodStats[]; metric: Metric; selected: number; onSelect: (i: number) => void }) {
  const max =
    metric === 'expense'
      ? Math.max(1, ...stats.map(s => Math.max(s.planExpense, s.factExpense)))
      : metric === 'income'
        ? Math.max(1, ...stats.map(s => Math.max(s.planIncome, s.factIncome)))
        : Math.max(1, ...stats.map(s => Math.abs(s.net)));
  const hasNeg = metric === 'net' && stats.some(s => s.net < 0);
  const hasPos = metric === 'net' && stats.some(s => s.net >= 0);
  // для «Итога» ноль посередине, если есть и плюсы, и минусы
  const zero = metric !== 'net' ? 0 : hasNeg && hasPos ? 50 : hasNeg ? 100 : 0;
  const h = (v: number) => `${(Math.abs(v) / max) * (metric === 'net' && hasNeg && hasPos ? 50 : 100)}%`;

  return (
    <div className="cmp-chart-block">
      <div className="cmp-legend" aria-hidden="true">
        {metric === 'expense' && (
          <>
            <span><i className="lg-plan" /> План</span>
            <span><i className="lg-paid" /> По плану</span>
            <span><i className="lg-unpl" /> Вне плана</span>
          </>
        )}
        {metric === 'income' && (
          <>
            <span><i className="lg-plan" /> План</span>
            <span><i className="lg-inc" /> Получено</span>
          </>
        )}
        {metric === 'net' && <span>Доходы − расходы за период</span>}
      </div>
      <div className="cmp-chart" role="group" aria-label="График по периодам">
        {metric === 'net' && <span className="cmp-zero" style={{ bottom: `${zero}%` }} />}
        {stats.map((s, i) => (
          <button
            key={s.period.id}
            type="button"
            className={`cmp-col${i === selected ? ' is-selected' : ''}${s.ongoing ? ' is-ongoing' : ''}`}
            onClick={() => onSelect(i)}
            aria-pressed={i === selected}
            aria-label={`${s.period.name}: ${
              metric === 'expense'
                ? `план ${fmt(s.planExpense)}, по плану ${fmt(s.paidPlanned)}, вне плана ${fmt(s.unplanned)}`
                : metric === 'income'
                  ? `план ${fmt(s.planIncome)}, получено ${fmt(s.factIncome)}`
                  : `итог ${signed(s.net)}`
            }`}
          >
            <span className="cmp-bars">
              {metric === 'expense' && (
                <>
                  <span className="cmp-bar bar-plan" style={{ height: h(s.planExpense) }} />
                  <span className="cmp-stack" style={{ height: h(s.factExpense) }}>
                    <span className="bar-unpl" style={{ flexGrow: s.unplanned }} />
                    <span className="bar-paid" style={{ flexGrow: s.paidPlanned }} />
                  </span>
                </>
              )}
              {metric === 'income' && (
                <>
                  <span className="cmp-bar bar-plan" style={{ height: h(s.planIncome) }} />
                  <span className="cmp-bar bar-inc" style={{ height: h(s.factIncome) }} />
                </>
              )}
              {metric === 'net' && (
                <span
                  className={`cmp-bar cmp-net ${s.net >= 0 ? 'bar-pos' : 'bar-neg'}`}
                  style={s.net >= 0 ? { bottom: `${zero}%`, height: h(s.net) } : { top: `${100 - zero}%`, height: h(s.net) }}
                />
              )}
            </span>
            <span className="cmp-x">
              {periodShort(s.period, stats[i - 1]?.period.start)}
              {s.ongoing && <span className="cmp-x-sub">идёт</span>}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
