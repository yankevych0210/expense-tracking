import { useEffect } from 'react';
import { Check, Plus, Scale } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { fmt } from '../lib/money';
import { accountBalance } from '../lib/calc';
import { finishBalanceSetup, markBalanceChecked } from '../db/ops';
import { ACCOUNT_ICONS } from '../screens/Accounts';

/**
 * Первый запуск с чистого листа: попросить ввести реальные остатки на счетах.
 * Без них «Свободно до конца периода» считается от нуля и ничего не значит.
 */
export function BalanceSetupCard() {
  const { data } = useApp();
  const setup = data.settings.balanceSetup;
  const accounts = data.accounts.filter(a => !a.archived).sort((a, b) => a.order - b.order);
  const done = new Set(setup?.done ?? []);
  const left = accounts.filter(a => !done.has(a.id)).length;
  const allDone = !!setup && accounts.length > 0 && left === 0;

  useEffect(() => {
    if (!allDone) return;
    void finishBalanceSetup();
    ui.toast('Балансы уточнены — «Свободно» считается по реальным деньгам');
  }, [allDone]);

  if (!setup || allDone) return null;

  return (
    <section className="card balance-setup" aria-labelledby="bs-title">
      <div className="bs-head">
        <span className="bs-icon" aria-hidden="true">
          <Scale size={20} />
        </span>
        <div>
          <h2 id="bs-title">Начните с реальных балансов</h2>
          <p>
            Введите, сколько денег сейчас на каждом счёте — посмотрите в банковском приложении. Тогда «Свободно» и лимит на день будут
            точными.
          </p>
        </div>
      </div>

      <div className="bs-list">
        {accounts.map(a => {
          const Icon = ACCOUNT_ICONS[a.kind];
          const bal = accountBalance(a, data.transactions);
          const ok = done.has(a.id);
          return (
            <div key={a.id} className={`bs-row${ok ? ' is-done' : ''}`}>
              <span className="bs-acc-icon" style={{ color: a.color }} aria-hidden="true">
                <Icon size={18} />
              </span>
              <span className="bs-name">
                {a.name}
                <span className="bs-bal">{fmt(bal, a.currency)}</span>
              </span>
              {ok ? (
                <span className="bs-ok">
                  <Check size={15} strokeWidth={2.6} /> Уточнён
                </span>
              ) : (
                <span className="bs-actions">
                  <button type="button" className="bs-btn is-primary" onClick={() => ui.open({ type: 'balance', account: a, balance: bal })}>
                    Ввести
                  </button>
                  <button
                    type="button"
                    className="bs-btn"
                    aria-label={`Баланс «${a.name}» верный`}
                    title="Баланс верный"
                    onClick={() => markBalanceChecked(a.id)}
                  >
                    Верно
                  </button>
                </span>
              )}
            </div>
          );
        })}
      </div>

      <div className="bs-foot">
        <button type="button" className="link-btn small" onClick={() => ui.open({ type: 'account' })}>
          <Plus size={15} /> Добавить счёт
        </button>
        <span className="bs-progress">
          {accounts.length - left} из {accounts.length}
        </span>
        <button
          type="button"
          className="link-btn small bs-skip"
          onClick={() => {
            void finishBalanceSetup();
            ui.toast('Балансы можно уточнить позже на вкладке «Счета»');
          }}
        >
          Позже
        </button>
      </div>
    </section>
  );
}
