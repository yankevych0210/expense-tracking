import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { fmt } from '../lib/money';
import { fmtLong, fmtShort, plural, today } from '../lib/dates';
import { RATE_WINDOW } from '../lib/forecast';
import { ForecastChart, forecastVerdict, useForecast } from '../components/Forecast';
import { Button, Sheet } from '../components/ui';

/** Прогноз подробно: расчёт, движения по дням, допущения */
export function ForecastSheet() {
  const f = useForecast();
  const { summary } = useApp();
  if (!f || !summary) return null;
  const v = forecastVerdict(f);
  const plus = f.events.filter(e => e.amount > 0).reduce((s, e) => s + e.amount, 0);
  const minus = f.events.filter(e => e.amount < 0).reduce((s, e) => s - e.amount, 0);
  const days = f.points.length;
  const eventDays = f.points.filter(p => p.events.length);
  const rows: [string, string, number][] = [
    ['', 'На счетах сейчас', f.cash],
    ['+', 'Доходы по плану', plus],
    ['−', 'Платежи по плану', minus],
    ['−', `Траты вне плана ≈ ${fmt(f.rate)} × ${days} ${plural(days, 'день', 'дня', 'дней')}`, f.spendAhead]
  ];
  return (
    <Sheet
      open
      onClose={ui.close}
      size="sm"
      title={`Хватит до ${fmtLong(f.end, false)}?`}
      footer={
        <Button variant="primary" size="lg" block onClick={ui.close}>
          Понятно
        </Button>
      }
    >
      <div className="free-explain">
        <div className={`fc-verdict is-${f.verdict}`}>
          <span className="fc-verdict-text">
            <strong>{v.title}</strong>
            <span>{v.text}</span>
          </span>
        </div>
        <ForecastChart f={f} tall />
        <div className="fe-calc" role="table" aria-label="Расчёт прогноза">
          {rows.map(([op, label, val]) => (
            <div key={label} className="fe-row" role="row">
              <span className="fe-op" aria-hidden="true">{op}</span>
              <span role="cell">{label}</span>
              <span role="cell" className="fe-val">{fmt(val)}</span>
            </div>
          ))}
          <div className="fe-row fe-total" role="row">
            <span className="fe-op" aria-hidden="true">=</span>
            <span role="cell">К {fmtLong(f.end, false)}</span>
            <span role="cell" className={`fe-val${f.endBalance < 0 ? ' tone-neg' : ''}`}>{fmt(f.endBalance)}</span>
          </div>
          <div className="fe-row fe-sub" role="row">
            <span className="fe-op" aria-hidden="true" />
            <span role="cell">Можно тратить вне плана, чтобы не уйти в минус</span>
            <span role="cell" className="fe-val">{fmt(f.safePerDay)} в день</span>
          </div>
        </div>

        {eventDays.length > 0 && (
          <div className="fc-days">
            <h4>Дальше по плану</h4>
            {eventDays.map(p => (
              <div key={p.date} className="fc-day">
                <div className="fc-day-head">
                  <span>{p.date === today() ? 'Сегодня' : fmtShort(p.date)}</span>
                  <span className={p.balance < 0 ? 'tone-neg' : ''}>останется {fmt(p.balance)}</span>
                </div>
                {p.events.map((e, i) => (
                  <div key={i} className="fc-ev">
                    <span className="fc-ev-title">
                      {e.title}
                      {e.assumed && <span className="fc-ev-note">{e.assumed === 'overdue' ? ' · просрочено' : ' · без срока'}</span>}
                    </span>
                    <span className={e.amount > 0 ? 'tone-pos' : ''}>
                      {e.amount > 0 ? '+' : '−'}
                      {fmt(Math.abs(e.amount))}
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}

        <ul className="fe-notes">
          <li>
            Средняя трата вне плана — по операциям без статьи плана за последние {f.rateDays ? `${f.rateDays} ${plural(f.rateDays, 'день', 'дня', 'дней')}` : `${RATE_WINDOW} дней`}
            {f.spentToday > 0 ? `; сегодня уже потрачено ${fmt(f.spentToday)}` : ''}.
          </li>
          <li>Просроченные платежи и платежи без срока считаем сегодняшними, доходы без срока — в последний день периода.</li>
          <li>«Можно в день» учитывает даты: даже в дни перед зарплатой баланс не уйдёт в минус.</li>
        </ul>
      </div>
    </Sheet>
  );
}
