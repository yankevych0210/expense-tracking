import type { ReactNode } from 'react';
import { AlertCircle, ArrowRight, Check, Pencil, Repeat, RotateCcw, Trash2 } from 'lucide-react';
import type { PlanItemView } from '../lib/calc';
import type { Account, Category, Transaction } from '../db/types';
import { fmt } from '../lib/money';
import { fmtDue } from '../lib/dates';
import { deletePlanItem, deleteTransaction, repeatTransaction, togglePlanItem } from '../db/ops';
import { ui } from '../lib/store';
import { CatBadge, CheckCircle } from './ui';
import { Swipeable } from './Swipeable';
import { CategoryIcon } from '../lib/icons';

export async function quickToggle(v: PlanItemView) {
  const wasDone = v.item.status === 'done' || v.item.status === 'skipped';
  const snap = await togglePlanItem(v.item.id);
  if (wasDone) ui.toast('Отметка снята', snap);
  else ui.toast(v.item.kind === 'income' ? 'Получено — записано в операции' : 'Оплачено — записано в операции', snap);
}

export function PlanRow({
  v,
  category,
  account,
  showCategory,
  handle
}: {
  v: PlanItemView;
  category?: Category;
  account?: Account;
  showCategory?: boolean;
  /** Ручка перетаскивания (вид «Свой порядок») */
  handle?: ReactNode;
}) {
  const { item } = v;
  const done = item.status === 'done';
  const skipped = item.status === 'skipped';
  const isForeign = item.currency !== 'UAH';
  const closed = done || skipped;
  return (
    <Swipeable
      right={{
        label: closed ? 'Вернуть' : item.kind === 'income' ? 'Получено' : 'Оплачено',
        icon: closed ? <RotateCcw size={20} /> : <Check size={20} strokeWidth={2.6} />,
        tone: closed ? 'neutral' : 'pos',
        onAction: () => quickToggle(v)
      }}
      left={[
        { label: 'Изменить', icon: <Pencil size={18} />, tone: 'neutral', onAction: () => ui.open({ type: 'plan', item }) },
        {
          label: 'Удалить',
          icon: <Trash2 size={18} />,
          tone: 'danger',
          onAction: async () => ui.toast('Статья удалена', await deletePlanItem(item.id))
        }
      ]}
    >
    <div
      className={`plan-row${done ? ' is-done' : ''}${skipped ? ' is-skipped' : ''}${v.overdue ? ' is-overdue' : ''}`}
      onClick={() => ui.open({ type: 'plan', item })}
      role="button"
      tabIndex={0}
      onKeyDown={e => e.key === 'Enter' && ui.open({ type: 'plan', item })}
    >
      <CheckCircle
        checked={done || skipped}
        partial={item.status === 'partial' ? v.progress : undefined}
        onToggle={() => quickToggle(v)}
        label={done ? 'Снять отметку' : 'Отметить выполненным'}
        kind={item.kind}
      />
      <div className="plan-main">
        <div className="plan-title">{item.title}</div>
        <div className="plan-meta">
          {showCategory && category && (
            <span className="meta-cat">
              <CategoryIcon category={category} size={12} /> {category.name}
            </span>
          )}
          {item.dueDate && !done && !skipped && (
            <span className={`meta-due${v.overdue ? ' is-overdue' : ''}`}>
              {v.overdue && <AlertCircle size={12} />}
              {fmtDue(item.dueDate)}
            </span>
          )}
          {skipped && <span className="meta-tag">пропущено</span>}
          {item.status === 'partial' && (
            <span className="meta-tag tag-partial">
              {fmt(v.factBase)} из {fmt(v.plannedBase)}
            </span>
          )}
          {account && <span className="meta-acc">{account.name}</span>}
          {item.recurring && (
            <span className="meta-icon" title="Регулярная статья — переносится в следующий период">
              <Repeat size={12} />
            </span>
          )}
        </div>
      </div>
      <div className="plan-amount">
        <span className={`amount${item.kind === 'income' ? ' is-income' : ''}`}>
          {item.kind === 'income' ? '+' : ''}
          {fmt(done ? v.factBase || v.plannedBase : item.status === 'partial' ? v.remainingBase : v.plannedBase)}
        </span>
        {isForeign && (
          <span className="amount-sub">
            {fmt(item.amount, item.currency)}
            {item.taxPercent ? ` −${item.taxPercent}%` : ''}
          </span>
        )}
        {item.status === 'partial' && !isForeign && <span className="amount-sub">осталось</span>}
      </div>
      {handle}
    </div>
    </Swipeable>
  );
}

export function TxRow({ tx, category, account, toAccount }: { tx: Transaction; category?: Category; account?: Account; toAccount?: Account }) {
  const isTransfer = tx.kind === 'transfer';
  const title = tx.note || (isTransfer ? 'Перевод' : category?.name ?? 'Без категории');
  return (
    <Swipeable
      right={{
        label: 'Повторить',
        icon: <Repeat size={20} />,
        tone: 'brand',
        onAction: async () => ui.toast('Повторено сегодня', await repeatTransaction(tx.id))
      }}
      left={[
        { label: 'Изменить', icon: <Pencil size={18} />, tone: 'neutral', onAction: () => ui.open({ type: 'tx', tx }) },
        {
          label: 'Удалить',
          icon: <Trash2 size={18} />,
          tone: 'danger',
          onAction: async () => ui.toast('Операция удалена', await deleteTransaction(tx.id))
        }
      ]}
    >
    <button type="button" className="tx-row" onClick={() => ui.open({ type: 'tx', tx })}>
      {isTransfer ? <CatBadge iconKey="transfer" /> : <CatBadge category={category} color={category?.color} />}
      <span className="tx-main">
        <span className="tx-title">{title}</span>
        <span className="tx-sub">
          {isTransfer ? (
            <>
              {account?.name ?? '—'} <ArrowRight size={11} /> {toAccount?.name ?? '—'}
            </>
          ) : (
            <>
              <span className="tx-sub-text">
                {tx.note && category ? `${category.name} · ` : ''}
                {account?.name ?? '—'}
              </span>
              {tx.planItemId && <span className="tx-plan">план</span>}
            </>
          )}
        </span>
      </span>
      <span className="tx-amounts">
        <span className={`amount${tx.kind === 'income' ? ' is-income' : ''}${isTransfer ? ' is-transfer' : ''}`}>
          {tx.kind === 'income' ? '+' : tx.kind === 'expense' ? '−' : ''}
          {fmt(tx.amount, tx.currency)}
        </span>
        {tx.currency !== 'UAH' && <span className="amount-sub">{fmt(tx.baseAmount)}</span>}
      </span>
    </button>
    </Swipeable>
  );
}
