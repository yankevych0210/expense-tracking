import { useId, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronRight, OctagonAlert } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { fmt } from '../lib/money';
import { fmtLong, fmtShort, today } from '../lib/dates';
import { buildForecast, type Forecast } from '../lib/forecast';
import { SectionTitle } from './ui';

export function useForecast() {
  const { data, summary } = useApp();
  return useMemo(() => (summary ? buildForecast(summary, data) : null), [summary, data]);
}

const dayLabel = (d: string) => (d === today() ? 'сегодня' : fmtShort(d));

/** Короткий вывод прогноза: заголовок и пояснение */
export function forecastVerdict(f: Forecast) {
  const endLabel = fmtLong(f.end, false);
  if (f.verdict === 'short') {
    return {
      title: `Не хватит ≈ ${fmt(Math.abs(f.endBalance))}`,
      text: f.firstNegative ? `При нынешних тратах деньги закончатся ${f.firstNegative.date === today() ? 'уже сегодня' : `около ${fmtShort(f.firstNegative.date)}`}` : ''
    };
  }
  if (f.verdict === 'gap') {
    const after = f.events.find(e => e.amount > 0 && e.date > f.min.date);
    return {
      title: 'Впритык: будет минус до прихода денег',
      text: `${dayLabel(f.min.date)} — около ${fmt(f.min.balance)}${after ? `, пока не придёт «${after.title}» ${fmtShort(after.date)}` : ''}. К ${endLabel} останется ≈ ${fmt(f.endBalance)}`
    };
  }
  return { title: 'Да, хватит', text: `К ${endLabel} останется ≈ ${fmt(f.endBalance)}` };
}

const ICON = { ok: CheckCircle2, gap: AlertTriangle, short: OctagonAlert };

/** График баланса по дням до конца периода */
export function ForecastChart({ f, tall }: { f: Forecast; tall?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<number | null>(null);
  // точка 0 — «сейчас», дальше — конец каждого дня
  const values = [f.cash, ...f.points.map(p => p.balance)];
  const n = values.length - 1;
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  const pad = (hi - lo) * 0.1 || 1;
  const yMin = lo - (lo < 0 ? pad : 0);
  const yMax = hi + pad;
  const x = (j: number) => (n ? (j / n) * 100 : 0);
  const y = (v: number) => 100 - ((v - yMin) / (yMax - yMin)) * 100;
  const zero = y(0);
  const line = values.map((v, j) => `${j ? 'L' : 'M'}${x(j).toFixed(3)},${y(v).toFixed(3)}`).join('');
  const area = `${line}L100,${zero}L0,${zero}Z`;
  const incomes = f.points.map((p, i) => ({ p, j: i + 1 })).filter(({ p }) => p.events.some(e => e.amount > 0));
  const showMin = f.verdict !== 'ok';
  const minJ = f.points.indexOf(f.min) + 1;

  const pick = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || !n) return;
    const j = Math.round(((clientX - r.left) / r.width) * n);
    setActive(Math.max(1, Math.min(n, j)));
  };
  const ap = active ? f.points[active - 1] : null;
  const uid = useId().replace(/:/g, '');

  return (
    <div className="fc-chart-wrap">
      <div
        ref={ref}
        className={`fc-chart${tall ? ' is-tall' : ''}`}
        onPointerMove={e => pick(e.clientX)}
        onPointerDown={e => pick(e.clientX)}
        onPointerLeave={e => e.pointerType === 'mouse' && setActive(null)}
        role="img"
        aria-label={`Баланс по дням: сейчас ${fmt(f.cash)}, минимум ${fmt(f.min.balance)} ${fmtShort(f.min.date)}, к ${fmtShort(f.end)} ${fmt(f.endBalance)}`}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <clipPath id={`fc-pos-${uid}`}>
              <rect x="0" y="0" width="100" height={zero} />
            </clipPath>
            <clipPath id={`fc-neg-${uid}`}>
              <rect x="0" y={zero} width="100" height={100 - zero} />
            </clipPath>
          </defs>
          <path d={area} className="fc-area" clipPath={`url(#fc-pos-${uid})`} />
          <path d={area} className="fc-area-neg" clipPath={`url(#fc-neg-${uid})`} />
          <line x1="0" x2="100" y1={zero} y2={zero} className="fc-zero" vectorEffect="non-scaling-stroke" />
          <path d={line} className="fc-line" vectorEffect="non-scaling-stroke" clipPath={`url(#fc-pos-${uid})`} />
          <path d={line} className="fc-line fc-line-neg" vectorEffect="non-scaling-stroke" clipPath={`url(#fc-neg-${uid})`} />
        </svg>
        {incomes.map(({ p, j }) => (
          <span key={p.date} className="fc-dot fc-dot-income" style={{ left: `${x(j)}%`, top: `${y(values[j])}%` }} />
        ))}
        {showMin && <span className="fc-dot fc-dot-min" style={{ left: `${x(minJ)}%`, top: `${y(f.min.balance)}%` }} />}
        {lo < 0 && (
          <span className="fc-zero-label" style={{ top: `${zero}%` }}>
            0
          </span>
        )}
        {ap && active && (
          <>
            <span className="fc-guide" style={{ left: `${x(active)}%` }} />
            <span className={`fc-dot fc-dot-active${ap.balance < 0 ? ' is-neg' : ''}`} style={{ left: `${x(active)}%`, top: `${y(ap.balance)}%` }} />
          </>
        )}
      </div>
      {ap ? (
        <div className="fc-axis fc-axis-active" role="status">
          <span>
            {fmtLong(ap.date, false)} · <strong className={ap.balance < 0 ? 'tone-neg' : ''}>{fmt(ap.balance)}</strong>
          </span>
          {ap.events.length > 0 && (
            <span className="fc-axis-ev">
              {ap.events
                .slice(0, 2)
                .map(e => `${e.amount > 0 ? '+' : '−'}${fmt(Math.abs(e.amount))} ${e.title}`)
                .join(', ')}
              {ap.events.length > 2 ? ` и ещё ${ap.events.length - 2}` : ''}
            </span>
          )}
        </div>
      ) : (
        <div className="fc-axis">
          <span>сейчас {fmt(f.cash)}</span>
          <span>
            {fmtShort(f.end)} · {fmt(f.endBalance)}
          </span>
        </div>
      )}
    </div>
  );
}

/** Карточка на «Обзоре» */
export function ForecastCard() {
  const f = useForecast();
  if (!f || f.points.length < 2) return null;
  const v = forecastVerdict(f);
  const Icon = ICON[f.verdict];
  const over = f.rate > f.safePerDay + 0.5;
  return (
    <section className={`card forecast is-${f.verdict}`}>
      <SectionTitle
        action={
          <button type="button" className="link-btn" onClick={() => ui.open({ type: 'forecast' })}>
            Подробнее <ChevronRight size={15} />
          </button>
        }
      >
        Хватит до {fmtLong(f.end, false)}?
      </SectionTitle>
      <div className="fc-verdict">
        <span className="fc-icon" aria-hidden="true">
          <Icon size={20} />
        </span>
        <span className="fc-verdict-text">
          <strong>{v.title}</strong>
          <span>{v.text}</span>
        </span>
      </div>
      <ForecastChart f={f} />
      <div className="fc-stats">
        <div>
          <span className="fc-stat-label">Тратите вне плана</span>
          <span className="fc-stat-value">{f.rateDays ? `${fmt(f.rate)} / день` : '—'}</span>
        </div>
        <div>
          <span className="fc-stat-label">Можно, чтобы хватило</span>
          <span className={`fc-stat-value ${over ? 'tone-warn' : 'tone-pos'}`}>{fmt(f.safePerDay)} / день</span>
        </div>
      </div>
      {f.rateDays === 0 ? (
        <div className="limit-foot">Трат вне плана пока нет — прогноз только по плану. Записывайте покупки, и он станет точнее.</div>
      ) : (
        f.rateDays < 7 && <div className="limit-foot">Среднее пока по {f.rateDays} дн. — прогноз уточнится через неделю записей.</div>
      )}
    </section>
  );
}
