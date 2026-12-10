import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { fmt } from '../lib/money';
import { fmtLong, plural } from '../lib/dates';
import { Button, Sheet } from '../components/ui';

/** Как считается «Свободно до конца периода» — на цифрах пользователя */
export function FreeSheet() {
  const { summary: s } = useApp();
  if (!s) return null;
  const rows: [string, string, number][] = [
    ['', 'На счетах сейчас', s.cashNow],
    ['+', 'Ещё придёт по плану', s.toReceive],
    ['−', 'Ещё оплатить по плану', s.toPay]
  ];
  return (
    <Sheet
      open
      onClose={ui.close}
      size="sm"
      title="Как считается «Свободно»"
      footer={
        <Button variant="primary" size="lg" block onClick={ui.close}>
          Понятно
        </Button>
      }
    >
      <div className="free-explain">
        <p className="card-text">
          Это деньги, которые можно тратить на жизнь до {fmtLong(s.period.end, false)}, не трогая запланированное: все обязательные платежи уже
          вычтены, а ожидаемые доходы — прибавлены.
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
            <span role="cell">Свободно</span>
            <span role="cell" className={`fe-val${s.free < 0 ? ' tone-neg' : ''}`}>{fmt(s.free)}</span>
          </div>
          {s.daysLeft > 0 && (
            <div className="fe-row fe-sub" role="row">
              <span className="fe-op" aria-hidden="true">÷</span>
              <span role="cell">
                {s.daysLeft} {plural(s.daysLeft, 'день', 'дня', 'дней')} до конца периода
              </span>
              <span role="cell" className="fe-val">{fmt(s.perDay)} в день</span>
            </div>
          )}
        </div>
        <ul className="fe-notes">
          <li>Отметили оплату по плану — деньги ушли со счёта, но и «к оплате» уменьшилось: «Свободно» не меняется.</li>
          <li>Трата вне плана уменьшает «На счетах» — и «Свободно» вместе с ним.</li>
          <li>Если число не сходится с реальностью — уточните балансы на вкладке «Счета».</li>
        </ul>
      </div>
    </Sheet>
  );
}
