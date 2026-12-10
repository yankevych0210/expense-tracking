import { useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import {
  createPeriod,
  deleteAccount,
  deleteCategory,
  deleteInstallment,
  deletePeriod,
  saveAccount,
  saveCategory,
  saveInstallment,
  savePeriod,
  setAccountBalance,
  suggestNextPeriod,
  updateSettings
} from '../db/ops';
import { SWATCHES } from '../db/seed';
import { fmt, parseAmount, CURRENCY_SYMBOL } from '../lib/money';
import { fmtShort, monthPeriod, today } from '../lib/dates';
import { CURRENCIES, type Account, type AccountKind, type Category, type Currency, type Installment, type Kind, type Period } from '../db/types';
import { ACCOUNT_KIND_LABEL } from '../screens/Accounts';
import { CatBadge, Button, Chip, Field, Segmented, Sheet, Switch } from '../components/ui';
import { CATEGORY_ICONS, categoryIconKey } from '../lib/icons';

function Swatches({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="swatches" role="radiogroup" aria-label="Цвет">
      {SWATCHES.map(c => (
        <button key={c} type="button" role="radio" aria-checked={value === c} className={`swatch${value === c ? ' is-active' : ''}`} style={{ background: c }} onClick={() => onChange(c)}>
          {value === c && <Check size={14} strokeWidth={3} />}
        </button>
      ))}
    </div>
  );
}

/* ───────────── Счёт ───────────── */

export function AccountSheet({ account }: { account?: Account }) {
  const { data } = useApp();
  const [name, setName] = useState(account?.name ?? '');
  const [kind, setKind] = useState<AccountKind>(account?.kind ?? 'card');
  const [currency, setCurrency] = useState<Currency>(account?.currency ?? 'UAH');
  const [color, setColor] = useState(account?.color ?? SWATCHES[0]);
  const [balance, setBalance] = useState(account ? '' : '');
  const [isDefault, setIsDefault] = useState(data.settings.defaultAccountId === account?.id);
  const [error, setError] = useState('');

  const submit = async () => {
    if (!name.trim()) return setError('Введите название');
    const id = await saveAccount({
      id: account?.id,
      name: name.trim(),
      kind,
      currency,
      color,
      initialBalance: account ? account.initialBalance : parseAmount(balance)
    });
    if (isDefault && data.settings.defaultAccountId !== id) await updateSettings({ defaultAccountId: id });
    ui.close();
    ui.toast(account ? 'Счёт обновлён' : 'Счёт добавлен');
  };

  return (
    <Sheet
      open
      onClose={ui.close}
      title={account ? 'Счёт' : 'Новый счёт'}
      size="sm"
      footer={
        <>
          {account && (
            <Button
              variant="danger"
              aria-label="Удалить"
              onClick={() =>
                ui.confirm({
                  title: `Удалить «${account.name}»?`,
                  text: 'Если по счёту есть операции, он будет скрыт в архив, а история сохранится.',
                  confirmLabel: 'Удалить',
                  danger: true,
                  onConfirm: async () => {
                    const r = await deleteAccount(account.id);
                    ui.toast(r === 'archived' ? 'Счёт перенесён в архив' : 'Счёт удалён');
                  }
                })
              }
            >
              <Trash2 size={17} />
            </Button>
          )}
          <Button variant="primary" size="lg" block onClick={submit}>
            {account ? 'Сохранить' : 'Добавить счёт'}
          </Button>
        </>
      }
    >
      <form className="form" onSubmit={e => (e.preventDefault(), submit())}>
        <Field label="Название">
          <input className="input" data-autofocus value={name} onChange={e => (setName(e.target.value), setError(''))} placeholder="Например: Монобанк" />
        </Field>
        <Field label="Тип" group>
          <div className="chips wrap">
            {(Object.keys(ACCOUNT_KIND_LABEL) as AccountKind[]).map(k => (
              <Chip key={k} active={kind === k} onClick={() => setKind(k)}>
                {ACCOUNT_KIND_LABEL[k]}
              </Chip>
            ))}
          </div>
        </Field>
        <Field label="Валюта" hint={account ? 'Валюту счёта с операциями лучше не менять' : undefined} group>
          <Segmented value={currency} onChange={setCurrency} options={CURRENCIES.map(c => ({ value: c, label: c }))} />
        </Field>
        {!account && (
          <Field label="Сколько на счёте сейчас">
            <div className="input-affix">
              <input className="input" inputMode="decimal" value={balance} onChange={e => setBalance(e.target.value)} placeholder="0" />
              <span>{CURRENCY_SYMBOL[currency]}</span>
            </div>
          </Field>
        )}
        <Field label="Цвет" group>
          <Swatches value={color} onChange={setColor} />
        </Field>
        <Switch checked={isDefault} onChange={setIsDefault} label="Основной счёт" hint="Подставляется по умолчанию в новые операции" />
        {error && <div className="form-error">{error}</div>}
      </form>
    </Sheet>
  );
}

export function BalanceSheet({ account, balance }: { account: Account; balance: number }) {
  const [value, setValue] = useState(String(Math.round(balance * 100) / 100));
  const submit = async () => {
    await setAccountBalance(account.id, balance, parseAmount(value));
    ui.close();
    ui.toast('Баланс уточнён');
  };
  return (
    <Sheet open onClose={ui.close} title={`Баланс: ${account.name}`} size="sm" footer={<Button variant="primary" size="lg" block onClick={submit}>Сохранить</Button>}>
      <form className="form" onSubmit={e => (e.preventDefault(), submit())}>
        <p className="card-text">
          Сейчас в приложении: <strong>{fmt(balance, account.currency)}</strong>. Введите реальный баланс из банковского приложения — разница будет учтена без
          создания операции.
        </p>
        <div className="amount-input">
          <input data-autofocus inputMode="decimal" value={value} onChange={e => setValue(e.target.value)} aria-label="Реальный баланс" style={{ width: `${Math.max(1, value.length) + 0.6}ch` }} />
          <span className="amount-cur">{CURRENCY_SYMBOL[account.currency]}</span>
        </div>
      </form>
    </Sheet>
  );
}

/* ───────────── Категория ───────────── */


export function CategorySheet({ category, kind }: { category?: Category; kind: Kind }) {
  const [name, setName] = useState(category?.name ?? '');
  const [icon, setIcon] = useState(category ? categoryIconKey(category) : kind === 'income' ? 'coins' : 'other');
  const [color, setColor] = useState(category?.color ?? SWATCHES[0]);
  const [limit, setLimit] = useState(category?.limit ? String(category.limit) : '');
  const [error, setError] = useState('');

  const submit = async () => {
    if (!name.trim()) return setError('Введите название');
    const l = parseAmount(limit);
    await saveCategory({ id: category?.id, kind, name: name.trim(), icon, emoji: undefined, color, limit: kind === 'expense' && l > 0 ? l : undefined });
    ui.close();
    ui.toast(category ? 'Категория обновлена' : 'Категория добавлена');
  };

  return (
    <Sheet
      open
      onClose={ui.close}
      size="sm"
      title={category ? 'Категория' : kind === 'income' ? 'Новая категория дохода' : 'Новая категория расхода'}
      footer={
        <>
          {category && (
            <Button
              variant="danger"
              aria-label="Удалить"
              onClick={async () => {
                const r = await deleteCategory(category.id);
                ui.close();
                ui.toast(r === 'archived' ? 'Категория скрыта — история сохранена' : 'Категория удалена');
              }}
            >
              <Trash2 size={17} />
            </Button>
          )}
          <Button variant="primary" size="lg" block onClick={submit}>
            Сохранить
          </Button>
        </>
      }
    >
      <form className="form" onSubmit={e => (e.preventDefault(), submit())}>
        <div className="cat-preview" style={{ '--c': color } as React.CSSProperties}>
          <CatBadge iconKey={icon} color={color} size={56} />
          <input className="input" data-autofocus value={name} onChange={e => (setName(e.target.value), setError(''))} placeholder="Название" aria-label="Название" />
        </div>
        <Field label="Иконка" group>
          <div className="icon-grid" style={{ '--c': color } as React.CSSProperties}>
            {Object.entries(CATEGORY_ICONS).map(([key, { icon: Icon, label }]) => (
              <button
                key={key}
                type="button"
                className={`icon-pick${icon === key ? ' is-active' : ''}`}
                onClick={() => setIcon(key)}
                aria-label={label}
                aria-pressed={icon === key}
                title={label}
              >
                <Icon size={20} />
              </button>
            ))}
          </div>
        </Field>
        <Field label="Цвет" group>
          <Swatches value={color} onChange={setColor} />
        </Field>
        {kind === 'expense' && (
          <Field label="Лимит на период" hint="Например, на продукты или кафе. Прогресс появится на главном экране.">
            <div className="input-affix">
              <input className="input" inputMode="decimal" value={limit} onChange={e => setLimit(e.target.value)} placeholder="Без лимита" />
              <span>₴</span>
            </div>
          </Field>
        )}
        {error && <div className="form-error">{error}</div>}
      </form>
    </Sheet>
  );
}

/* ───────────── Периоды ───────────── */

export function PeriodSheet({ period }: { period?: Period }) {
  const { data, period: active } = useApp();
  const suggestion = active ? suggestNextPeriod(active) : { ...monthPeriod(today()) };
  const [name, setName] = useState(period?.name ?? suggestion.name);
  const [start, setStart] = useState(period?.start ?? suggestion.start);
  const [end, setEnd] = useState(period?.end ?? suggestion.end);
  const [copyFrom, setCopyFrom] = useState(active?.id ?? '');
  const [copyRecurring, setCopyRecurring] = useState(true);
  const [addInst, setAddInst] = useState(true);
  const [error, setError] = useState('');

  const recurringCount = data.planItems.filter(i => i.periodId === copyFrom && i.recurring && !i.installmentId).length;
  const instCount = data.installments.filter(i => i.active && i.paymentsDone < i.paymentsTotal).length;

  const submit = async () => {
    if (!name.trim()) return setError('Введите название');
    if (!start || !end || end < start) return setError('Проверьте даты');
    if (period) {
      await savePeriod({ ...period, name: name.trim(), start, end });
      ui.close();
      ui.toast('Период обновлён');
    } else {
      await createPeriod({ name: name.trim(), start, end, copyFromPeriodId: copyFrom || undefined, copyRecurring, addInstallments: addInst });
      ui.close();
      ui.toast(`Период «${name.trim()}» создан`);
    }
  };

  return (
    <Sheet
      open
      onClose={ui.close}
      size="sm"
      title={period ? 'Период' : 'Новый период'}
      footer={
        <>
          {period && (
            <Button
              variant="danger"
              aria-label="Удалить"
              onClick={() =>
                ui.confirm({
                  title: `Удалить «${period.name}»?`,
                  text: 'Статьи плана этого периода будут удалены. Операции (реальные траты и поступления) останутся.',
                  confirmLabel: 'Удалить период',
                  danger: true,
                  onConfirm: async () => {
                    await deletePeriod(period.id);
                    ui.toast('Период удалён');
                  }
                })
              }
            >
              <Trash2 size={17} />
            </Button>
          )}
          <Button variant="primary" size="lg" block onClick={submit}>
            {period ? 'Сохранить' : 'Создать период'}
          </Button>
        </>
      }
    >
      <form className="form" onSubmit={e => (e.preventDefault(), submit())}>
        <Field label="Название">
          <input className="input" value={name} onChange={e => (setName(e.target.value), setError(''))} />
        </Field>
        <div className="form-row">
          <Field label="Начало" className="grow">
            <input className="input" type="date" value={start} onChange={e => setStart(e.target.value)} />
          </Field>
          <Field label="Конец" className="grow">
            <input className="input" type="date" value={end} onChange={e => setEnd(e.target.value)} />
          </Field>
        </div>
        <p className="field-hint">Период может быть любым: календарный месяц или, например, «от зарплаты до зарплаты».</p>
        {!period && (
          <>
            {data.periods.length > 0 && (
              <>
                <Field label="Взять регулярные статьи из">
                  <select className="input" value={copyFrom} onChange={e => setCopyFrom(e.target.value)}>
                    <option value="">Не переносить</option>
                    {[...data.periods].reverse().map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </Field>
                {copyFrom && (
                  <Switch
                    checked={copyRecurring}
                    onChange={setCopyRecurring}
                    label={`Перенести регулярные статьи (${recurringCount})`}
                    hint="Зарплаты, коммуналка, связь — с теми же суммами, сроки сдвинутся"
                  />
                )}
              </>
            )}
            {instCount > 0 && <Switch checked={addInst} onChange={setAddInst} label={`Добавить платежи по рассрочкам (${instCount})`} />}
          </>
        )}
        {error && <div className="form-error">{error}</div>}
      </form>
    </Sheet>
  );
}

export function PeriodsSheet() {
  const { data, period: active } = useApp();
  return (
    <Sheet
      open
      onClose={ui.close}
      size="sm"
      title="Периоды"
      footer={
        <Button variant="primary" size="lg" block onClick={() => ui.open({ type: 'period' })}>
          <Plus size={18} /> Новый период
        </Button>
      }
    >
      <div className="list">
        {[...data.periods].reverse().map(p => {
          const items = data.planItems.filter(i => i.periodId === p.id);
          const isActive = p.id === active?.id;
          const t = today();
          const now = t >= p.start && t <= p.end;
          return (
            <div key={p.id} className={`period-row${isActive ? ' is-active' : ''}`}>
              <button
                type="button"
                className="period-pick"
                onClick={async () => {
                  await updateSettings({ activePeriodId: p.id });
                  ui.close();
                }}
              >
                <span className="radio" aria-hidden="true">{isActive && <Check size={13} strokeWidth={3} />}</span>
                <span className="list-main">
                  <span>
                    {p.name} {now && <span className="acc-default">сейчас</span>}
                  </span>
                  <span className="list-sub">
                    {fmtShort(p.start)} – {fmtShort(p.end)} · {items.length} статей
                  </span>
                </span>
              </button>
              <button type="button" className="link-btn" onClick={() => ui.open({ type: 'period', period: p })}>
                Изменить
              </button>
            </div>
          );
        })}
      </div>
    </Sheet>
  );
}

/* ───────────── Рассрочка ───────────── */

export function InstallmentSheet({ installment }: { installment?: Installment }) {
  const { data } = useApp();
  const [title, setTitle] = useState(installment?.title ?? '');
  const [payment, setPayment] = useState(installment ? String(installment.payment) : '');
  const [total, setTotal] = useState(installment ? String(installment.paymentsTotal) : '');
  const [done, setDone] = useState(installment ? String(installment.paymentsDone) : '0');
  const [day, setDay] = useState(installment ? String(installment.dayOfMonth) : '7');
  const [accountId, setAccountId] = useState(installment?.accountId ?? '');
  const [active, setActive] = useState(installment?.active ?? true);
  const [error, setError] = useState('');

  const p = parseAmount(payment);
  const n = Math.round(parseAmount(total));
  const d = Math.round(parseAmount(done));

  const submit = async () => {
    if (!title.trim()) return setError('Введите название');
    if (p <= 0 || n <= 0) return setError('Укажите платёж и количество платежей');
    await saveInstallment({
      id: installment?.id,
      title: title.trim(),
      payment: p,
      paymentsTotal: n,
      paymentsDone: Math.min(n, Math.max(0, d)),
      dayOfMonth: Math.min(31, Math.max(1, Math.round(parseAmount(day)) || 1)),
      accountId: accountId || undefined,
      categoryId: installment?.categoryId ?? 'c_loans',
      active,
      createdAt: installment?.createdAt ?? Date.now()
    } as Omit<Installment, 'id' | 'createdAt'> & { id?: string });
    ui.close();
    ui.toast(installment ? 'Рассрочка обновлена' : 'Рассрочка добавлена');
  };

  return (
    <Sheet
      open
      onClose={ui.close}
      size="sm"
      title={installment ? 'Рассрочка' : 'Новая рассрочка'}
      footer={
        <>
          {installment && (
            <Button
              variant="danger"
              aria-label="Удалить"
              onClick={async () => {
                await deleteInstallment(installment.id);
                ui.close();
                ui.toast('Рассрочка удалена');
              }}
            >
              <Trash2 size={17} />
            </Button>
          )}
          <Button variant="primary" size="lg" block onClick={submit}>
            Сохранить
          </Button>
        </>
      }
    >
      <form className="form" onSubmit={e => (e.preventDefault(), submit())}>
        <Field label="Название">
          <input className="input" data-autofocus value={title} onChange={e => (setTitle(e.target.value), setError(''))} placeholder="Например: Монобанк — телефон" />
        </Field>
        <div className="form-row">
          <Field label="Платёж в месяц" className="grow">
            <div className="input-affix">
              <input className="input" inputMode="decimal" value={payment} onChange={e => setPayment(e.target.value)} placeholder="0" />
              <span>₴</span>
            </div>
          </Field>
          <Field label="Число месяца">
            <input className="input narrow" inputMode="numeric" value={day} onChange={e => setDay(e.target.value)} />
          </Field>
        </div>
        <div className="form-row">
          <Field label="Всего платежей" className="grow">
            <input className="input" inputMode="numeric" value={total} onChange={e => setTotal(e.target.value)} placeholder="6" />
          </Field>
          <Field label="Уже оплачено" className="grow">
            <input className="input" inputMode="numeric" value={done} onChange={e => setDone(e.target.value)} />
          </Field>
        </div>
        {p > 0 && n > 0 && (
          <div className="calc-note">
            Осталось {Math.max(0, n - d)} × {fmt(p)} = <strong>{fmt(Math.max(0, n - d) * p)}</strong>
          </div>
        )}
        <Field label="Счёт списания" group>
          <div className="chips wrap">
            <Chip active={!accountId} onClick={() => setAccountId('')}>Не указан</Chip>
            {data.accounts
              .filter(a => !a.archived)
              .map(a => (
                <Chip key={a.id} active={accountId === a.id} onClick={() => setAccountId(a.id)} color={a.color}>
                  {a.name}
                </Chip>
              ))}
          </div>
        </Field>
        <Switch checked={active} onChange={setActive} label="Активна" hint="Платёж будет добавляться в новые периоды" />
        {error && <div className="form-error">{error}</div>}
      </form>
    </Sheet>
  );
}

/* ───────────── Подтверждение ───────────── */

export function ConfirmSheet({ title, text, confirmLabel, danger, onConfirm }: { title: string; text: string; confirmLabel: string; danger?: boolean; onConfirm: () => void | Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <Sheet
      open
      onClose={ui.close}
      size="sm"
      title={title}
      footer={
        <>
          <Button size="lg" block onClick={ui.close}>
            Отмена
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            size="lg"
            block
            disabled={busy}
            className={danger ? 'btn-danger-solid' : ''}
            onClick={async () => {
              setBusy(true);
              ui.close();
              await onConfirm();
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="card-text">{text}</p>
    </Sheet>
  );
}
