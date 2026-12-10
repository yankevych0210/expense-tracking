import { useState } from 'react';
import { Ban, CalendarPlus, CircleDollarSign, RotateCcw, Trash2, X } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { deletePlanItem, savePlanItem, setPlanSkipped } from '../db/ops';
import { fmt, fromBase, parseAmount, planNet, round2, toBase, CURRENCY_SYMBOL } from '../lib/money';
import { fmtLong, today } from '../lib/dates';
import { reminderSettings } from '../lib/reminders';
import { exportToCalendar } from './RemindersSheet';
import { groupTxByPlan, viewPlanItem } from '../lib/calc';
import { CURRENCIES, type Currency, type Kind, type PlanItem } from '../db/types';
import { Button, Chip, Field, Progress, Segmented, Sheet, Switch } from '../components/ui';
import { CategoryIcon } from '../lib/icons';

export function PlanSheet({ item, preset }: { item?: PlanItem; preset?: Partial<PlanItem> }) {
  const { data, period } = useApp();
  const { rates } = data.settings;
  const init = { ...preset, ...item };

  const [kind, setKind] = useState<Kind>(init.kind ?? 'expense');
  const [title, setTitle] = useState(init.title ?? '');
  const [amount, setAmount] = useState(init.amount ? String(init.amount) : '');
  const [currency, setCurrency] = useState<Currency>(init.currency ?? 'UAH');
  const [tax, setTax] = useState(init.taxPercent ? String(init.taxPercent) : '');
  const [categoryId, setCategoryId] = useState(init.categoryId ?? '');
  const [accountId, setAccountId] = useState(init.accountId ?? '');
  const [dueDate, setDueDate] = useState(init.dueDate ?? '');
  const [recurring, setRecurring] = useState(init.recurring ?? false);
  const [note, setNote] = useState(init.note ?? '');
  const [periodId, setPeriodId] = useState(init.periodId ?? period?.id ?? '');
  const [error, setError] = useState('');

  const cats = data.categories.filter(c => c.kind === kind && (!c.archived || c.id === categoryId));
  const accounts = data.accounts.filter(a => !a.archived || a.id === accountId);
  const view = item ? viewPlanItem(item, groupTxByPlan(data.transactions), rates) : undefined;
  const value = parseAmount(amount);
  const taxValue = parseAmount(tax);
  const net = planNet({ amount: value, taxPercent: taxValue });
  const showTax = kind === 'income' && (currency !== 'UAH' || !!tax);

  const submit = async () => {
    if (!title.trim()) return setError('Введите название');
    if (value <= 0) return setError('Введите сумму');
    if (!periodId) return setError('Нет периода — создайте его в настройках');
    await savePlanItem({
      id: item?.id,
      periodId,
      kind,
      title: title.trim(),
      amount: round2(value),
      currency,
      taxPercent: kind === 'income' && taxValue > 0 ? taxValue : undefined,
      categoryId: categoryId || undefined,
      accountId: accountId || undefined,
      dueDate: dueDate || undefined,
      recurring,
      note: note.trim() || undefined,
      installmentId: item?.installmentId
    });
    ui.close();
    ui.toast(item ? 'Статья обновлена' : 'Статья добавлена в план');
  };

  const status = item?.status;
  return (
    <Sheet
      open
      onClose={ui.close}
      title={item ? (kind === 'income' ? 'Доход по плану' : 'Расход по плану') : 'Новая статья плана'}
      footer={
        <>
          {item && (
            <Button
              variant="danger"
              aria-label="Удалить"
              onClick={async () => {
                const snap = await deletePlanItem(item.id);
                ui.close();
                ui.toast('Статья удалена', snap);
              }}
            >
              <Trash2 size={17} />
            </Button>
          )}
          <Button variant="primary" size="lg" block onClick={submit}>
            {item ? 'Сохранить' : 'Добавить'}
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
        {view && item && (
          <div className={`plan-status status-${status}`}>
            <div className="pst-head">
              <span className="pst-label">
                {status === 'done' ? (kind === 'income' ? 'Получено' : 'Оплачено') : status === 'skipped' ? 'Пропущено в этом периоде' : status === 'partial' ? 'Частично' : 'Ожидается'}
              </span>
              <span className="pst-val">
                {fmt(view.factBase)} <span className="muted">из {fmt(view.plannedBase)}</span>
              </span>
            </div>
            <Progress value={view.progress} tone={kind === 'income' ? 'pos' : 'brand'} thin />
            {view.txs.length > 0 && (
              <ul className="pst-txs">
                {view.txs.map(t => (
                  <li key={t.id}>
                    <button type="button" onClick={() => ui.open({ type: 'tx', tx: t })}>
                      <span>{fmtLong(t.date, false)}</span>
                      <span>{fmt(t.amount, t.currency)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="pst-actions">
              {status !== 'done' && status !== 'skipped' && (
                <Button
                  size="sm"
                  variant="soft"
                  onClick={() => {
                    const acc = data.accounts.find(a => a.id === (item.accountId ?? data.settings.defaultAccountId));
                    ui.open({
                      type: 'tx',
                      preset: {
                        kind: item.kind,
                        planItemId: item.id,
                        categoryId: item.categoryId,
                        accountId: acc?.id,
                        note: item.title
                      }
                    });
                  }}
                >
                  <CircleDollarSign size={15} /> {kind === 'income' ? 'Записать поступление' : 'Записать оплату'}
                </Button>
              )}
              {status === 'skipped' ? (
                <Button size="sm" variant="ghost" onClick={() => setPlanSkipped(item.id, false).then(() => ui.close())}>
                  <RotateCcw size={15} /> Вернуть в план
                </Button>
              ) : status !== 'done' ? (
                <Button size="sm" variant="ghost" onClick={() => setPlanSkipped(item.id, true).then(() => { ui.close(); ui.toast('Статья пропущена — не учитывается в расчётах'); })}>
                  <Ban size={15} /> Пропустить
                </Button>
              ) : null}
              {status !== 'done' && status !== 'skipped' && item.dueDate && item.dueDate >= today() && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => exportToCalendar([{ item, amount: view.remainingBase }], reminderSettings(data.settings), 'kopilka-platezh.ics')}
                >
                  <CalendarPlus size={15} /> Напомнить
                </Button>
              )}
            </div>
          </div>
        )}

        {!item && (
          <Segmented
            value={kind}
            onChange={k => {
              setKind(k);
              setCategoryId('');
            }}
            options={[
              { value: 'expense', label: 'Расход' },
              { value: 'income', label: 'Доход' }
            ]}
          />
        )}

        <Field label="Название">
          <input
            className="input"
            data-autofocus
            value={title}
            onChange={e => {
              setTitle(e.target.value);
              setError('');
            }}
            placeholder={kind === 'expense' ? 'Например: Коммунальные услуги' : 'Например: Зарплата'}
          />
        </Field>

        <div className="form-row">
          <Field label="Сумма" className="grow">
            <div className="input-affix">
              <input
                className="input"
                inputMode="decimal"
                value={amount}
                onChange={e => {
                  setAmount(e.target.value);
                  setError('');
                }}
                placeholder="0"
              />
              <span>{CURRENCY_SYMBOL[currency]}</span>
            </div>
          </Field>
          <Field label="Валюта">
            <select className="input" value={currency} onChange={e => setCurrency(e.target.value as Currency)}>
              {CURRENCIES.map(c => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
          {showTax && (
            <Field label="Налог, %">
              <input className="input narrow" inputMode="decimal" value={tax} onChange={e => setTax(e.target.value)} placeholder="0" />
            </Field>
          )}
        </div>
        {kind === 'income' && !showTax && (
          <button type="button" className="link-btn small" onClick={() => setTax('5')}>
            + Учесть налог
          </button>
        )}
        {(currency !== 'UAH' || taxValue > 0) && value > 0 && (
          <div className="calc-note">
            {fmt(value, currency)}
            {taxValue > 0 && ` − ${taxValue}% = ${fmt(net, currency, { decimals: currency === 'UAH' ? 0 : 2 })}`}
            {currency !== 'UAH' && ` ≈ ${fmt(toBase(net, currency, rates))} по курсу ${rates[currency]}`}
          </div>
        )}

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

        <div className="form-row">
          <Field label="Срок" className="grow">
            <input className="input" type="date" value={dueDate} min={period?.start} onChange={e => setDueDate(e.target.value)} />
          </Field>
          {dueDate && (
            <button type="button" className="btn btn-ghost btn-md field-side-btn" onClick={() => setDueDate('')}>
              <X size={15} /> Без срока
            </button>
          )}
          {data.periods.length > 1 && (
            <Field label="Период" className="grow">
              <select className="input" value={periodId} onChange={e => setPeriodId(e.target.value)}>
                {data.periods.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>

        <Field label={kind === 'income' ? 'Куда поступит' : 'С какого счёта'} group>
          <div className="chips wrap">
            <Chip active={!accountId} onClick={() => setAccountId('')}>Основной</Chip>
            {accounts.map(a => (
              <Chip key={a.id} active={accountId === a.id} onClick={() => setAccountId(a.id)} color={a.color}>
                {a.name}
              </Chip>
            ))}
          </div>
        </Field>

        <Switch checked={recurring} onChange={setRecurring} label="Регулярная статья" hint="Переносится в следующий период при его создании" />

        <Field label="Заметка">
          <textarea className="input" rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="Необязательно" />
        </Field>

        {currency !== 'UAH' && accountId && (() => {
          const acc = data.accounts.find(a => a.id === accountId);
          return acc && acc.currency !== currency ? (
            <div className="field-hint">
              При отметке на счёт «{acc.name}» запишется ≈ {fmt(fromBase(toBase(net, currency, rates), acc.currency, rates), acc.currency)}
            </div>
          ) : null;
        })()}

        {error && <div className="form-error">{error}</div>}
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}
