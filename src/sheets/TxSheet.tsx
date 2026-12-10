import { useMemo, useState } from 'react';
import { ArrowDown, Trash2 } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { deleteTransaction, saveQuickTemplate, saveTransaction, type TxDraft } from '../db/ops';
import { rankCategories } from '../lib/quick';
import { QuickBar } from '../components/QuickBar';
import { fmt, fromBase, parseAmount, round2, toBase, CURRENCY_SYMBOL } from '../lib/money';
import { addDays, today } from '../lib/dates';
import type { Transaction, TxKind } from '../db/types';
import { Button, Chip, Field, Segmented, Sheet, Switch } from '../components/ui';
import { CategoryIcon } from '../lib/icons';

export function TxSheet({ tx, preset }: { tx?: Transaction; preset?: Partial<TxDraft> }) {
  const { data, summary } = useApp();
  const { settings } = data;
  const accounts = data.accounts.filter(a => !a.archived || a.id === tx?.accountId || a.id === tx?.toAccountId);
  const init = { ...preset, ...tx };
  const fallbackAcc = settings.defaultAccountId ?? accounts[0]?.id ?? '';

  const [kind, setKind] = useState<TxKind>(init.kind ?? 'expense');
  const [amount, setAmount] = useState(init.amount ? String(init.amount) : '');
  const [accountId, setAccountId] = useState(init.accountId ?? fallbackAcc);
  const [toAccountId, setToAccountId] = useState(init.toAccountId ?? accounts.find(a => a.id !== (init.accountId ?? fallbackAcc))?.id ?? '');
  const [toAmount, setToAmount] = useState(init.toAmount ? String(init.toAmount) : '');
  const [categoryId, setCategoryId] = useState(init.categoryId ?? '');
  const [date, setDate] = useState(init.date ?? today());
  const [note, setNote] = useState(init.note ?? '');
  const [planItemId, setPlanItemId] = useState(init.planItemId ?? '');
  const [error, setError] = useState('');
  const [pin, setPin] = useState(false);
  const isNewFree = !tx && !preset?.planItemId;

  const account = accounts.find(a => a.id === accountId);
  const toAccount = accounts.find(a => a.id === toAccountId);
  const currency = account?.currency ?? 'UAH';
  const cats = useMemo(
    () => rankCategories(data.categories.filter(c => c.kind === (kind === 'income' ? 'income' : 'expense') && (!c.archived || c.id === categoryId)), data.transactions),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.categories, data.transactions, kind]
  );
  const crossCurrency = kind === 'transfer' && toAccount && toAccount.currency !== currency;

  // Открытые статьи плана того же типа — чтобы связать операцию с планом
  const planOptions = useMemo(() => {
    if (kind === 'transfer' || !summary) return [];
    return (kind === 'income' ? summary.incomes : summary.expenses).filter(
      v => v.item.id === planItemId || v.item.status === 'planned' || v.item.status === 'partial'
    );
  }, [kind, summary, planItemId]);

  const submit = async () => {
    const value = parseAmount(amount);
    if (value <= 0) return setError('Введите сумму');
    if (!accountId) return setError('Выберите счёт');
    if (kind === 'transfer' && (!toAccountId || toAccountId === accountId)) return setError('Выберите другой счёт для перевода');
    let toAmt: number | undefined;
    if (kind === 'transfer' && toAccount) {
      toAmt = crossCurrency
        ? parseAmount(toAmount) || round2(fromBase(toBase(value, currency, settings.rates), toAccount.currency, settings.rates))
        : value;
    }
    await saveTransaction({
      id: tx?.id,
      kind,
      amount: round2(value),
      currency,
      accountId,
      toAccountId: kind === 'transfer' ? toAccountId : undefined,
      toAmount: toAmt,
      categoryId: kind === 'transfer' ? undefined : categoryId || undefined,
      planItemId: kind === 'transfer' ? undefined : planItemId || undefined,
      date,
      note: note.trim() || undefined
    });
    if (pin && kind !== 'transfer') {
      const cat = data.categories.find(c => c.id === categoryId);
      await saveQuickTemplate({
        kind,
        title: note.trim() || cat?.name || (kind === 'income' ? 'Доход' : 'Трата'),
        amount: round2(toBase(value, currency, settings.rates)),
        categoryId: categoryId || undefined,
        accountId
      });
    }
    ui.close();
    ui.toast(tx ? 'Операция обновлена' : pin ? 'Записано и закреплено в быстрых тратах' : 'Операция записана');
  };

  const pickPlan = (id: string) => {
    setPlanItemId(id);
    const v = planOptions.find(p => p.item.id === id);
    if (v) {
      if (v.item.categoryId) setCategoryId(v.item.categoryId);
      if (!amount) setAmount(String(round2(fromBase(v.remainingBase, currency, settings.rates))));
      if (v.item.accountId) setAccountId(v.item.accountId);
    }
  };

  return (
    <Sheet
      open
      onClose={ui.close}
      title={tx ? 'Операция' : 'Новая операция'}
      footer={
        <>
          {tx && (
            <Button
              variant="danger"
              aria-label="Удалить операцию"
              title="Удалить операцию"
              onClick={async () => {
                const snap = await deleteTransaction(tx.id);
                ui.close();
                ui.toast('Операция удалена', snap);
              }}
            >
              <Trash2 size={17} />
            </Button>
          )}
          <Button variant="primary" size="lg" block onClick={submit}>
            {tx ? 'Сохранить' : 'Записать'}
          </Button>
        </>
      }
    >
      <form
        className="form"
        onSubmit={e => {
          e.preventDefault();
          submit();
        }}
      >
        <Segmented
          value={kind}
          onChange={k => {
            setKind(k);
            setCategoryId('');
            setPlanItemId('');
          }}
          options={[
            { value: 'expense', label: 'Расход' },
            { value: 'income', label: 'Доход' },
            { value: 'transfer', label: 'Перевод' }
          ]}
        />

        {isNewFree && kind !== 'transfer' && (
          <QuickBar compact onDone={ui.close} />
        )}

        <div className={`amount-input kind-${kind}`}>
          <input
            data-autofocus
            inputMode="decimal"
            placeholder="0"
            value={amount}
            style={{ width: `${Math.max(1, amount.length) + 0.6}ch` }}
            onChange={e => {
              setAmount(e.target.value);
              setError('');
            }}
            aria-label="Сумма"
          />
          <span className="amount-cur">{CURRENCY_SYMBOL[currency]}</span>
        </div>
        {currency !== 'UAH' && parseAmount(amount) > 0 && (
          <div className="field-hint center">≈ {fmt(toBase(parseAmount(amount), currency, settings.rates))}</div>
        )}

        {kind === 'transfer' ? (
          <>
            <Field label="Со счёта" group>
              <div className="chips wrap">
                {accounts.map(a => (
                  <Chip key={a.id} active={accountId === a.id} onClick={() => setAccountId(a.id)} color={a.color}>
                    {a.name}
                  </Chip>
                ))}
              </div>
            </Field>
            <div className="transfer-arrow">
              <ArrowDown size={18} />
            </div>
            <Field label="На счёт" group>
              <div className="chips wrap">
                {accounts
                  .filter(a => a.id !== accountId)
                  .map(a => (
                    <Chip key={a.id} active={toAccountId === a.id} onClick={() => setToAccountId(a.id)} color={a.color}>
                      {a.name}
                    </Chip>
                  ))}
              </div>
            </Field>
            {crossCurrency && toAccount && (
              <Field label={`Зачислено, ${CURRENCY_SYMBOL[toAccount.currency]}`} hint="Оставьте пустым — посчитаем по курсу">
                <input className="input" inputMode="decimal" value={toAmount} onChange={e => setToAmount(e.target.value)} placeholder="авто" />
              </Field>
            )}
          </>
        ) : (
          <>
            <Field label="Категория" group>
              <div className="cat-grid">
                {cats.map(c => (
                  <button
                    key={c.id}
                    type="button"
                    className={`cat-pick${categoryId === c.id ? ' is-active' : ''}`}
                    style={{ '--c': c.color } as React.CSSProperties}
                    onClick={() => setCategoryId(categoryId === c.id ? '' : c.id)}
                  >
                    <span className="cat-pick-icon"><CategoryIcon category={c} size={20} /></span>
                    <span className="cat-pick-name">{c.name}</span>
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Счёт" group>
              <div className="chips wrap">
                {accounts.map(a => (
                  <Chip key={a.id} active={accountId === a.id} onClick={() => setAccountId(a.id)} color={a.color}>
                    {a.name}
                  </Chip>
                ))}
              </div>
            </Field>
          </>
        )}

        <div className="form-row">
          <Field label="Дата">
            <input className="input" type="date" value={date} onChange={e => setDate(e.target.value || today())} />
          </Field>
          <div className="date-quick">
            <Chip active={date === today()} onClick={() => setDate(today())}>Сегодня</Chip>
            <Chip active={date === addDays(today(), -1)} onClick={() => setDate(addDays(today(), -1))}>Вчера</Chip>
          </div>
        </div>

        <Field label="Заметка">
          <input className="input" value={note} onChange={e => setNote(e.target.value)} placeholder={kind === 'expense' ? 'Например: Сильпо' : 'Необязательно'} />
        </Field>

        {planOptions.length > 0 && (
          <Field label="Статья плана" hint="Связанная операция закрывает статью плана полностью или частично">
            <select className="input" value={planItemId} onChange={e => pickPlan(e.target.value)}>
              <option value="">Вне плана</option>
              {planOptions.map(v => (
                <option key={v.item.id} value={v.item.id}>
                  {v.item.title} — {fmt(v.item.status === 'partial' ? v.remainingBase : v.plannedBase)}
                </option>
              ))}
            </select>
          </Field>
        )}
        {isNewFree && kind !== 'transfer' && (
          <Switch checked={pin} onChange={setPin} label="Закрепить в быстрых тратах" hint="Потом такая операция записывается одним касанием на главном экране" />
        )}
        {error && <div className="form-error">{error}</div>}
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}
