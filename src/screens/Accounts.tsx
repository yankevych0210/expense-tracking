import { ArrowLeftRight, Banknote, Bitcoin, CreditCard, PiggyBank, Plus, Wallet, CalendarPlus } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { fmt, toBase } from '../lib/money';
import { accountBalance } from '../lib/calc';
import { addInstallmentToPeriod } from '../db/ops';
import type { AccountKind } from '../db/types';
import { Button, Progress, SectionTitle } from '../components/ui';
import { Tip } from '../components/Tip';
import { GoalsSection } from '../components/Goals';
import { BalanceTrend } from '../components/BalanceTrend';

export const ACCOUNT_ICONS: Record<AccountKind, typeof Wallet> = {
  card: CreditCard,
  cash: Banknote,
  crypto: Bitcoin,
  savings: PiggyBank,
  other: Wallet
};

export const ACCOUNT_KIND_LABEL: Record<AccountKind, string> = {
  card: 'Карта',
  cash: 'Наличные',
  crypto: 'Крипто',
  savings: 'Накопления',
  other: 'Другое'
};

export function Accounts() {
  const { data, period } = useApp();
  const { rates } = data.settings;
  const accounts = data.accounts.filter(a => !a.archived);
  const balances = accounts.map(a => ({ a, bal: accountBalance(a, data.transactions) }));
  const total = balances.reduce((s, x) => s + toBase(x.bal, x.a.currency, rates), 0);
  const savings = balances.filter(x => x.a.kind === 'savings').reduce((s, x) => s + toBase(x.bal, x.a.currency, rates), 0);
  const installments = data.installments.filter(i => i.active);
  const instLeft = installments.reduce((s, i) => s + i.payment * (i.paymentsTotal - i.paymentsDone), 0);
  const instMonthly = installments.filter(i => i.paymentsDone < i.paymentsTotal).reduce((s, i) => s + i.payment, 0);

  return (
    <div className="accounts">
      <section className="total-card">
        <div className="tc-label">Всего на счетах</div>
        <div className="tc-value">{fmt(total)}</div>
        <div className="tc-sub">
          {accounts.length} {accounts.length === 1 ? 'счёт' : accounts.length < 5 ? 'счёта' : 'счетов'}
          {savings > 0 && ` · в накоплениях ${fmt(savings)}`}
        </div>
        <div className="tc-actions">
          <Button variant="soft" size="sm" onClick={() => ui.open({ type: 'tx', preset: { kind: 'transfer' } })}>
            <ArrowLeftRight size={15} /> Перевод
          </Button>
          <Button variant="soft" size="sm" onClick={() => ui.open({ type: 'account' })}>
            <Plus size={15} /> Счёт
          </Button>
        </div>
      </section>

      <Tip id="accounts" title="Счета — где лежат деньги">
        Карты, наличные, накопления, крипта — каждый в своей валюте. Если сумма разошлась с банком, нажмите «Уточнить баланс» на счёте:
        разница учтётся без лишней операции.
      </Tip>

      <div className="acc-grid">
        {balances.map(({ a, bal }) => {
          const Icon = ACCOUNT_ICONS[a.kind];
          return (
            <article key={a.id} className="acc-card" style={{ '--acc': a.color } as React.CSSProperties}>
              <button type="button" className="acc-main" onClick={() => ui.open({ type: 'account', account: a })}>
                <span className="acc-icon">
                  <Icon size={18} />
                </span>
                {data.settings.defaultAccountId === a.id && <span className="acc-default acc-default-corner">основной</span>}
                <span className="acc-name">{a.name}</span>
                <span className="acc-kind">{ACCOUNT_KIND_LABEL[a.kind]}</span>
                <span className={`acc-bal${bal < 0 ? ' tone-neg' : ''}`}>{fmt(bal, a.currency)}</span>
                {a.currency !== 'UAH' && <span className="acc-base">≈ {fmt(toBase(bal, a.currency, rates))}</span>}
              </button>
              <button type="button" className="acc-fix" onClick={() => ui.open({ type: 'balance', account: a, balance: bal })}>
                Уточнить баланс
              </button>
            </article>
          );
        })}
        <button type="button" className="acc-card acc-add" onClick={() => ui.open({ type: 'account' })}>
          <Plus size={22} />
          <span>Добавить счёт</span>
        </button>
      </div>

      <BalanceTrend />

      <GoalsSection />

      <section className="card">
        <SectionTitle
          action={
            <button type="button" className="link-btn" onClick={() => ui.open({ type: 'installment' })}>
              <Plus size={15} /> Добавить
            </button>
          }
        >
          Рассрочки и кредиты
        </SectionTitle>
        {installments.length === 0 ? (
          <div className="soft-empty">
            Добавьте «оплату частями» или кредит — приложение будет помнить, сколько платежей осталось, и само добавит платёж в план нового периода.
          </div>
        ) : (
          <>
            <div className="inst-summary">
              <span>
                В месяц: <strong>{fmt(instMonthly)}</strong>
              </span>
              <span>
                Осталось выплатить: <strong>{fmt(instLeft)}</strong>
              </span>
            </div>
            <div className="inst-list">
              {installments.map(i => {
                const left = i.paymentsTotal - i.paymentsDone;
                const acc = data.accounts.find(a => a.id === i.accountId);
                const inPeriod = period && data.planItems.some(p => p.installmentId === i.id && p.periodId === period.id);
                return (
                  <div key={i.id} className="inst">
                    <button type="button" className="inst-main" onClick={() => ui.open({ type: 'installment', installment: i })}>
                      <span className="inst-title">{i.title}</span>
                      <span className="inst-sub">
                        {fmt(i.payment)} / мес · {i.dayOfMonth}-го числа{acc ? ` · ${acc.name}` : ''}
                      </span>
                      <Progress value={i.paymentsTotal ? i.paymentsDone / i.paymentsTotal : 0} thin tone={left === 0 ? 'pos' : 'brand'} />
                      <span className="inst-foot">
                        <span>
                          {i.paymentsDone} из {i.paymentsTotal} платежей
                        </span>
                        <span>{left === 0 ? 'Выплачено' : `осталось ${fmt(left * i.payment)}`}</span>
                      </span>
                    </button>
                    {period && left > 0 && (
                      <button
                        type="button"
                        className={`inst-add${inPeriod ? ' is-in' : ''}`}
                        disabled={!!inPeriod}
                        onClick={async () => {
                          const r = await addInstallmentToPeriod(i.id, period.id);
                          ui.toast(r === 'added' ? `Платёж добавлен в «${period.name}»` : 'Уже в плане');
                        }}
                      >
                        <CalendarPlus size={15} />
                        {inPeriod ? 'В плане' : 'В план'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
