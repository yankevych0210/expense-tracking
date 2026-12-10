import { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { adjustGoal, deleteGoal, saveGoal } from '../db/ops';
import { SWATCHES } from '../db/seed';
import { goalView } from '../lib/calc';
import { CURRENCY_SYMBOL, fmt, parseAmount, round2 } from '../lib/money';
import { fmtLong, today } from '../lib/dates';
import { CURRENCIES, type Currency, type Goal } from '../db/types';
import { Button, CatBadge, Field, Progress, Segmented, Sheet } from '../components/ui';
import { IconPicker, Swatches } from '../components/pickers';

type Mode = 'manual' | 'account';

/** Создание и правка цели накопления */
export function GoalSheet({ goal }: { goal?: Goal }) {
  const { data } = useApp();
  const accounts = data.accounts.filter(a => !a.archived);
  const savingsFirst = [...accounts].sort((a, b) => Number(b.kind === 'savings') - Number(a.kind === 'savings'));
  const linked = goal?.accountId ? accounts.find(a => a.id === goal.accountId) : undefined;

  const [name, setName] = useState(goal?.name ?? '');
  const [icon, setIcon] = useState(goal?.icon ?? 'savings');
  const [color, setColor] = useState(goal?.color ?? SWATCHES[2]);
  const [target, setTarget] = useState(goal ? String(goal.target) : '');
  const [currency, setCurrency] = useState<Currency>(goal?.currency ?? 'UAH');
  const [deadline, setDeadline] = useState(goal?.deadline ?? '');
  const [mode, setMode] = useState<Mode>(linked ? 'account' : 'manual');
  const [accountId, setAccountId] = useState(linked?.id ?? savingsFirst[0]?.id ?? '');
  const [saved, setSaved] = useState(goal && !linked && goal.saved ? String(goal.saved) : '');
  const [error, setError] = useState('');

  const draft: Goal = {
    id: goal?.id ?? 'draft',
    name,
    icon,
    color,
    target: parseAmount(target),
    currency,
    deadline: deadline || undefined,
    accountId: mode === 'account' ? accountId || undefined : undefined,
    saved: mode === 'manual' ? parseAmount(saved) : 0,
    order: goal?.order ?? 0,
    createdAt: goal?.createdAt ?? 0
  };
  const v = draft.target > 0 ? goalView(draft, data) : undefined;

  const submit = async () => {
    if (!name.trim()) return setError('Введите название');
    if (!(draft.target > 0)) return setError('Укажите, сколько нужно накопить');
    if (mode === 'account' && !accountId) return setError('Выберите счёт');
    await saveGoal({
      id: goal?.id,
      name: name.trim(),
      icon,
      color,
      target: round2(draft.target),
      currency,
      deadline: draft.deadline,
      accountId: draft.accountId,
      saved: round2(draft.saved)
    });
    ui.close();
    ui.toast(goal ? 'Цель обновлена' : 'Цель добавлена');
  };

  return (
    <Sheet
      open
      onClose={ui.close}
      size="sm"
      title={goal ? 'Цель' : 'Новая цель'}
      footer={
        <>
          {goal && (
            <Button
              variant="danger"
              aria-label="Удалить цель"
              onClick={async () => {
                const snap = await deleteGoal(goal.id);
                ui.close();
                ui.toast(`Цель «${goal.name}» удалена`, snap);
              }}
            >
              <Trash2 size={17} />
            </Button>
          )}
          <Button variant="primary" size="lg" block onClick={submit}>
            {goal ? 'Сохранить' : 'Добавить цель'}
          </Button>
        </>
      }
    >
      <form className="form" onSubmit={e => (e.preventDefault(), submit())}>
        <div className="cat-preview" style={{ '--c': color } as React.CSSProperties}>
          <CatBadge iconKey={icon} color={color} size={56} />
          <input
            className="input"
            data-autofocus
            value={name}
            onChange={e => (setName(e.target.value), setError(''))}
            placeholder="Например: отпуск, ноутбук"
            aria-label="Название цели"
          />
        </div>

        <div className="form-row">
          <Field label="Сколько нужно" className="grow">
            <div className="input-affix">
              <input className="input" inputMode="decimal" value={target} onChange={e => (setTarget(e.target.value), setError(''))} placeholder="0" />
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
        </div>

        <div className="form-row">
          <Field label="К какой дате" className="grow" hint={deadline ? undefined : 'Необязательно — со сроком посчитаем, сколько откладывать в месяц'}>
            <input className="input" type="date" value={deadline} min={today()} onChange={e => setDeadline(e.target.value)} />
          </Field>
          {deadline && (
            <button type="button" className="btn btn-ghost btn-md field-side-btn" onClick={() => setDeadline('')}>
              <X size={15} /> Без срока
            </button>
          )}
        </div>

        <Field label="Где копите" group>
          <Segmented
            value={mode}
            onChange={setMode}
            ariaLabel="Где копите"
            options={[
              { value: 'manual', label: 'Отмечать вручную' },
              { value: 'account', label: 'Отдельный счёт' }
            ]}
          />
          <span className="field-hint">
            {mode === 'account'
              ? 'Прогресс — баланс этого счёта. Пополнять цель — переводом на него.'
              : 'Деньги остаются на ваших счетах, а цель запоминает, сколько из них отложено.'}
          </span>
        </Field>

        {mode === 'account' ? (
          accounts.length ? (
            <Field label="Счёт">
              <select className="input" value={accountId} onChange={e => (setAccountId(e.target.value), setError(''))}>
                {savingsFirst.map(a => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <div className="soft-empty">Сначала добавьте счёт на вкладке «Счета».</div>
          )
        ) : (
          <Field label="Уже отложено">
            <div className="input-affix">
              <input className="input" inputMode="decimal" value={saved} onChange={e => setSaved(e.target.value)} placeholder="0" />
              <span>{CURRENCY_SYMBOL[currency]}</span>
            </div>
          </Field>
        )}

        {v && (
          <div className="goal-preview" style={{ '--c': color } as React.CSSProperties}>
            <Progress value={v.ratio} color={color} />
            <span>
              {v.reached
                ? 'Цель уже достигнута'
                : v.monthly !== undefined && draft.deadline
                  ? `≈ ${fmt(v.monthly, currency)} в месяц, чтобы успеть к ${fmtLong(draft.deadline)}`
                  : `Осталось ${fmt(v.left, currency)}`}
            </span>
          </div>
        )}

        <Field label="Иконка" group>
          <IconPicker value={icon} color={color} onChange={setIcon} />
        </Field>
        <Field label="Цвет" group>
          <Swatches value={color} onChange={setColor} />
        </Field>
        {error && <div className="form-error">{error}</div>}
      </form>
    </Sheet>
  );
}

/** Пополнить или снять с цели без привязанного счёта */
export function GoalMoneySheet({ goal, mode: initialMode }: { goal: Goal; mode: 'add' | 'take' }) {
  const { data } = useApp();
  const [mode, setMode] = useState(initialMode);
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const v = goalView(goal, data);
  const value = parseAmount(amount);
  const next = Math.max(0, v.saved + (mode === 'add' ? value : -value));
  const sym = CURRENCY_SYMBOL[goal.currency];

  const quick = [
    v.monthly !== undefined && v.monthly > 0 ? { label: `${fmt(Math.ceil(v.monthly), goal.currency)} · план на месяц`, value: Math.ceil(v.monthly) } : undefined,
    v.left > 0 ? { label: `${fmt(v.left, goal.currency)} · до цели`, value: round2(v.left) } : undefined
  ].filter((x): x is { label: string; value: number } => !!x && mode === 'add');

  const submit = async () => {
    if (!(value > 0)) return setError('Введите сумму');
    if (mode === 'take' && value > v.saved + 0.005) return setError(`На цели только ${fmt(v.saved, goal.currency)}`);
    const snap = await adjustGoal(goal.id, mode === 'add' ? value : -value);
    ui.close();
    ui.toast(mode === 'add' ? `+${fmt(value, goal.currency)} на «${goal.name}»` : `−${fmt(value, goal.currency)} с «${goal.name}»`, snap);
  };

  return (
    <Sheet
      open
      onClose={ui.close}
      size="sm"
      title={goal.name}
      footer={
        <Button variant="primary" size="lg" block onClick={submit}>
          {mode === 'add' ? 'Отложить' : 'Снять'}
        </Button>
      }
    >
      <form className="form" onSubmit={e => (e.preventDefault(), submit())}>
        <Segmented
          value={mode}
          onChange={m => (setMode(m), setError(''))}
          ariaLabel="Действие"
          options={[
            { value: 'add', label: 'Отложить' },
            { value: 'take', label: 'Снять' }
          ]}
        />
        <Field label="Сумма">
          <div className="input-affix">
            <input className="input" data-autofocus inputMode="decimal" value={amount} onChange={e => (setAmount(e.target.value), setError(''))} placeholder="0" />
            <span>{sym}</span>
          </div>
        </Field>
        {quick.length > 0 && (
          <div className="chips wrap">
            {quick.map(q => (
              <button key={q.label} type="button" className="chip" onClick={() => (setAmount(String(q.value)), setError(''))}>
                {q.label}
              </button>
            ))}
          </div>
        )}
        <div className="goal-preview" style={{ '--c': goal.color } as React.CSSProperties}>
          <Progress value={goal.target ? next / goal.target : 0} color={goal.color} />
          <span>
            {value > 0 ? 'Станет' : 'Сейчас'}: <strong>{fmt(value > 0 ? next : v.saved, goal.currency)}</strong> из {fmt(goal.target, goal.currency)}
          </span>
        </div>
        <p className="field-hint">Это отметка: деньги остаются на ваших счетах и в «Свободно». Чтобы отделить их по-настоящему, привяжите цель к счёту накоплений.</p>
        {error && <div className="form-error">{error}</div>}
      </form>
    </Sheet>
  );
}
