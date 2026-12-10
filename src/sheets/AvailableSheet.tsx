import { useMemo } from 'react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { fmt } from '../lib/money';
import { fmtLong, fmtShort, today } from '../lib/dates';
import { availableNow } from '../lib/available';
import { Button, Sheet } from '../components/ui';

export function useAvailable() {
  const { data, summary } = useApp();
  return useMemo(() => (summary ? availableNow(summary, data) : null), [summary, data]);
}

const day = (d: string) => (d === today() ? 'сегодня' : fmtShort(d));

/** Как считается «Свободно прямо сейчас» */
export function AvailableSheet() {
  const a = useAvailable();
  const { summary: s } = useApp();
  if (!a || !s) return null;
  const covered = a.payments.reduce((x, e) => x - e.amount, 0) - a.mustPay;
  const rows: [string, string, number][] = [
    ['', 'На картах и наличными', a.spendable],
    ...(a.reserved > 0.5 ? ([['−', 'Отложено на цели', a.reserved]] as [string, string, number][]) : []),
    ...(a.mustPay > 0.5 ? ([['−', a.until ? `Держим на платежи до ${day(a.until)}` : 'Держим на платежи', a.mustPay]] as [string, string, number][]) : [])
  ];
  return (
    <Sheet
      open
      onClose={ui.close}
      size="sm"
      title="Свободно прямо сейчас"
      footer={
        <Button variant="primary" size="lg" block onClick={ui.close}>
          Понятно
        </Button>
      }
    >
      <div className="free-explain">
        <p className="card-text">
          Сколько можно потратить сегодня так, чтобы все платежи по плану прошли вовремя. Доходы здесь считаются только в день, когда придут, а
          накопления и отложенное на цели не трогаем.
        </p>
        <div className="fe-calc" role="table" aria-label="Расчёт">
          {rows.map(([op, label, v]) => (
            <div key={label} className="fe-row" role="row">
              <span className="fe-op" aria-hidden="true">{op}</span>
              <span role="cell">{label}</span>
              <span role="cell" className="fe-val">{fmt(v)}</span>
            </div>
          ))}
          <div className="fe-row fe-total" role="row">
            <span className="fe-op" aria-hidden="true">=</span>
            <span role="cell">Можно потратить сейчас</span>
            <span role="cell" className={`fe-val${a.available < 0 ? ' tone-neg' : ''}`}>{fmt(a.available)}</span>
          </div>
          {a.savings > 0.5 && (
            <div className="fe-row fe-sub" role="row">
              <span className="fe-op" aria-hidden="true" />
              <span role="cell">Не трогаем: на счетах накоплений</span>
              <span role="cell" className="fe-val">{fmt(a.savings)}</span>
            </div>
          )}
        </div>

        {a.payments.length > 0 && (
          <div className="fc-days">
            <h4>Платежи до {a.until ? fmtLong(a.until, false) : 'прихода денег'}</h4>
            <div className="fc-day">
              {a.payments.map((e, i) => (
                <div key={i} className="fc-ev">
                  <span className="fc-ev-title">
                    {e.title}
                    <span className="fc-ev-note"> · {e.assumed === 'overdue' ? 'просрочено' : e.assumed === 'undated' ? 'без срока' : day(e.date)}</span>
                  </span>
                  <span>−{fmt(-e.amount)}</span>
                </div>
              ))}
              {covered > 0.5 && (
                <div className="fc-ev muted">
                  <span className="fc-ev-title">Доходы до этого дня покрывают часть</span>
                  <span>+{fmt(covered)}</span>
                </div>
              )}
            </div>
          </div>
        )}

        <ul className="fe-notes">
          {a.nextIncome && (
            <li>
              Дальше деньги придут {day(a.nextIncome.date)} — «{a.nextIncome.title}», +{fmt(a.nextIncome.amount)}. После этого свободных денег станет больше.
            </li>
          )}
          <li>«Свободно до {fmtLong(s.period.end, false)}» на главном экране — за весь период, с учётом будущих доходов. Это число — на сегодня.</li>
          <li>Просроченные платежи и платежи без срока считаем сегодняшними. Счёт накоплений можно поменять на обычный в настройках счёта.</li>
        </ul>
      </div>
    </Sheet>
  );
}
