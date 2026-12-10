import { useMemo, useRef, useState } from 'react';
import { useApp } from '../lib/context';
import { fmt } from '../lib/money';
import { fmtLong, fmtShort, MONTHS_NOM } from '../lib/dates';
import { balanceHistory, rangeStart, type BalanceHistory, type HistoryRange } from '../lib/balanceHistory';
import { SectionTitle, Segmented } from './ui';

const RANGE_LABEL: Record<HistoryRange, string> = { '1m': 'за месяц', '3m': 'за 3 месяца', '6m': 'за полгода', '1y': 'за год', all: 'за всё время' };
const signed = (n: number) => `${n > 0.5 ? '+' : n < -0.5 ? '−' : ''}${fmt(Math.abs(n))}`;
const tone = (n: number) => (n > 0.5 ? 'tone-pos' : n < -0.5 ? 'tone-neg' : 'muted');
const monthName = (ym: string) => MONTHS_NOM[Number(ym.slice(5, 7)) - 1];

/** Карточка «Динамика баланса и накоплений» (вкладка «Счета») */
export function BalanceTrend() {
  const { data } = useApp();
  const [range, setRange] = useState<HistoryRange>(() => (localStorage.getItem('kopilka.trend.range') as HistoryRange) || '3m');
  const h = useMemo(() => balanceHistory(data, rangeStart(range, data)), [data, range]);
  const first = h.points[0];
  const last = h.points[h.points.length - 1];
  const choose = (r: HistoryRange) => {
    setRange(r);
    localStorage.setItem('kopilka.trend.range', r);
  };

  return (
    <section className="card trend">
      <SectionTitle>Динамика баланса</SectionTitle>
      <Segmented
        size="sm"
        value={range}
        onChange={choose}
        ariaLabel="Период графика"
        options={[
          { value: '1m', label: 'Месяц' },
          { value: '3m', label: '3 мес' },
          { value: '6m', label: 'Полгода' },
          { value: '1y', label: 'Год' },
          { value: 'all', label: 'Всё' }
        ]}
      />
      <div className="trend-legend">
        <div className="tl-item">
          <span className="tl-label">
            <i className="tl-swatch tl-total" /> Всего на счетах
          </span>
          <span className="tl-value">{fmt(last.total)}</span>
          <span className={`tl-delta ${tone(last.total - first.total)}`}>
            {signed(last.total - first.total)} {RANGE_LABEL[range]}
          </span>
        </div>
        {h.hasSavings && (
          <div className="tl-item">
            <span className="tl-label">
              <i className="tl-swatch tl-savings" /> Накопления
            </span>
            <span className="tl-value">{fmt(last.savings)}</span>
            <span className={`tl-delta ${tone(last.savings - first.savings)}`}>
              {signed(last.savings - first.savings)} {RANGE_LABEL[range]}
            </span>
          </div>
        )}
      </div>
      <TrendChart h={h} />
      {h.months.length > 1 && (
        <div className="trend-months" role="table" aria-label="По месяцам">
          <div className={`tm-row tm-head${h.hasSavings ? "" : " no-sav"}`} role="row">
            <span role="columnheader">Месяц</span>
            <span role="columnheader">На конец</span>
            <span role="columnheader">Изменение</span>
            {h.hasSavings && <span role="columnheader">Накопления</span>}
          </div>
          {[...h.months]
            .reverse()
            .slice(0, 6)
            .map(m => (
              <div key={m.month} className={`tm-row${h.hasSavings ? '' : ' no-sav'}`} role="row">
                <span role="cell">
                  {monthName(m.month)}
                  {m.date === h.to && <span className="cmp-ongoing">сейчас</span>}
                </span>
                <span role="cell" className="cmp-num">{fmt(m.total)}</span>
                <span role="cell" className={`cmp-num ${tone(m.dTotal)}`}>{signed(m.dTotal)}</span>
                {h.hasSavings && <span role="cell" className={`cmp-num ${tone(m.dSavings)}`}>{signed(m.dSavings)}</span>}
              </div>
            ))}
        </div>
      )}
      <p className="trend-note">
        История восстановлена по операциям, валюты — по текущему курсу. «Уточнить баланс» сдвигает всю линию, а не отдельный день.
        {!h.hasSavings && ' Чтобы видеть накопления отдельно, отметьте счёт типом «Накопления».'}
      </p>
    </section>
  );
}

function TrendChart({ h }: { h: BalanceHistory }) {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const pts = h.points;
  const n = pts.length - 1;
  const vals = pts.flatMap(p => (h.hasSavings ? [p.total, p.savings] : [p.total]));
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  if (hi - lo < 1) {
    hi += 1000;
    lo -= 1000;
  }
  const pad = (hi - lo) * 0.08;
  const yMin = lo - pad;
  const yMax = hi + pad;
  const x = (i: number) => (n ? (i / n) * 100 : 50);
  const y = (v: number) => 100 - ((v - yMin) / (yMax - yMin)) * 100;
  const path = (f: (p: (typeof pts)[number]) => number) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(3)},${y(f(p)).toFixed(3)}`).join('');
  const ticks = [hi, (hi + lo) / 2, lo];

  const pick = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || !n) return;
    setActive(Math.max(0, Math.min(n, Math.round(((clientX - r.left) / r.width) * n))));
  };
  const ap = active !== null ? pts[active] : null;
  const zeroInside = lo < 0 && hi > 0;

  return (
    <div className="fc-chart-wrap">
      <div className="trend-plot">
        <div className="trend-ticks" aria-hidden="true">
          {ticks.map((t, i) => (
            <span key={i} style={{ top: `${y(t)}%` }}>
              {fmt(t).replace(/\s?₴$/, '')}
            </span>
          ))}
        </div>
        <div
          ref={ref}
          className="fc-chart trend-chart"
          onPointerMove={e => pick(e.clientX)}
          onPointerDown={e => pick(e.clientX)}
          onPointerLeave={e => e.pointerType === 'mouse' && setActive(null)}
          role="img"
          aria-label={`Баланс с ${fmtLong(h.from)} по ${fmtLong(h.to)}: было ${fmt(pts[0].total)}, стало ${fmt(pts[n].total)}`}
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {ticks.map((t, i) => (
              <line key={i} x1="0" x2="100" y1={y(t)} y2={y(t)} className="trend-grid" vectorEffect="non-scaling-stroke" />
            ))}
            {zeroInside && <line x1="0" x2="100" y1={y(0)} y2={y(0)} className="fc-zero" vectorEffect="non-scaling-stroke" />}
            <path d={path(p => p.total)} className="fc-line" vectorEffect="non-scaling-stroke" />
            {h.hasSavings && <path d={path(p => p.savings)} className="fc-line trend-line-sav" vectorEffect="non-scaling-stroke" />}
          </svg>
          <span className="fc-dot trend-dot" style={{ left: `${x(n)}%`, top: `${y(pts[n].total)}%` }} />
          {h.hasSavings && <span className="fc-dot trend-dot trend-dot-sav" style={{ left: `${x(n)}%`, top: `${y(pts[n].savings)}%` }} />}
          {ap && active !== null && (
            <>
              <span className="fc-guide" style={{ left: `${x(active)}%` }} />
              <span className="fc-dot fc-dot-active" style={{ left: `${x(active)}%`, top: `${y(ap.total)}%` }} />
              {h.hasSavings && <span className="fc-dot fc-dot-active trend-dot-sav" style={{ left: `${x(active)}%`, top: `${y(ap.savings)}%` }} />}
            </>
          )}
        </div>
      </div>
      {ap ? (
        <div className="fc-axis fc-axis-active" role="status">
          <span>{fmtLong(ap.date, false)}</span>
          <span>
            <strong>{fmt(ap.total)}</strong>
            {h.hasSavings && <> · накопления {fmt(ap.savings)}</>}
          </span>
        </div>
      ) : (
        <div className="fc-axis trend-axis">
          <span>{fmtShort(h.from)}</span>
          <span>сегодня</span>
        </div>
      )}
    </div>
  );
}
