import { useMemo, useState } from 'react';
import { ArrowLeftRight, Search, X } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { fmt } from '../lib/money';
import { fmtDayHeader } from '../lib/dates';
import type { Transaction, TxKind } from '../db/types';
import { Button, Chip, Empty, Segmented } from '../components/ui';
import { TxRow } from '../components/rows';
import { Tip } from '../components/Tip';
import { CategoryIcon } from '../lib/icons';

type KindFilter = 'all' | TxKind;

export function Transactions() {
  const { data, period } = useApp();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<KindFilter>('all');
  const [scope, setScope] = useState<'period' | 'all'>(period ? 'period' : 'all');
  const [accountId, setAccountId] = useState<string>('');
  const [catId, setCatId] = useState<string>('');

  const catMap = useMemo(() => new Map(data.categories.map(c => [c.id, c])), [data.categories]);
  const accMap = useMemo(() => new Map(data.accounts.map(a => [a.id, a])), [data.accounts]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return data.transactions
      .filter(t => {
        if (scope === 'period' && period && (t.date < period.start || t.date > period.end)) return false;
        if (kind !== 'all' && t.kind !== kind) return false;
        if (accountId && t.accountId !== accountId && t.toAccountId !== accountId) return false;
        if (catId && t.categoryId !== catId) return false;
        if (needle) {
          const hay = [t.note, catMap.get(t.categoryId ?? '')?.name, accMap.get(t.accountId)?.name, String(t.amount)].join(' ').toLowerCase();
          if (!hay.includes(needle)) return false;
        }
        return true;
      })
      .sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1));
  }, [data.transactions, q, kind, scope, accountId, catId, period, catMap, accMap]);

  const days = useMemo(() => {
    const m = new Map<string, Transaction[]>();
    for (const t of filtered) {
      const arr = m.get(t.date);
      if (arr) arr.push(t);
      else m.set(t.date, [t]);
    }
    return [...m.entries()];
  }, [filtered]);

  const totals = filtered.reduce(
    (acc, t) => {
      if (t.kind === 'income') acc.inc += t.baseAmount;
      if (t.kind === 'expense') acc.exp += t.baseAmount;
      return acc;
    },
    { inc: 0, exp: 0 }
  );

  const usedCats = data.categories.filter(c => !c.archived && data.transactions.some(t => t.categoryId === c.id));

  return (
    <div className="tx-screen">
      <div className="search">
        <Search size={18} />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Поиск по заметке, категории, сумме" aria-label="Поиск" />
        {q && (
          <button type="button" className="search-clear" aria-label="Очистить" onClick={() => setQ('')}>
            <X size={16} />
          </button>
        )}
      </div>

      <div className="filters">
        <Segmented
          size="sm"
          value={kind}
          onChange={setKind}
          ariaLabel="Тип операций"
          options={[
            { value: 'all', label: 'Все' },
            { value: 'expense', label: 'Расходы' },
            { value: 'income', label: 'Доходы' },
            { value: 'transfer', label: 'Переводы' }
          ]}
        />
        {period && (
          <Segmented
            size="sm"
            value={scope}
            onChange={setScope}
            ariaLabel="Период"
            options={[
              { value: 'period', label: 'Период' },
              { value: 'all', label: 'Всё время' }
            ]}
          />
        )}
      </div>

      <div className="chips scroll-x">
        <Chip active={!accountId} onClick={() => setAccountId('')}>Все счета</Chip>
        {data.accounts
          .filter(a => !a.archived)
          .map(a => (
            <Chip key={a.id} active={accountId === a.id} onClick={() => setAccountId(accountId === a.id ? '' : a.id)} color={a.color}>
              {a.name}
            </Chip>
          ))}
      </div>
      {usedCats.length > 0 && (
        <div className="chips scroll-x">
          <Chip active={!catId} onClick={() => setCatId('')}>Все категории</Chip>
          {usedCats.map(c => (
            <Chip key={c.id} active={catId === c.id} onClick={() => setCatId(catId === c.id ? '' : c.id)}>
              <CategoryIcon category={c} size={14} /> {c.name}
            </Chip>
          ))}
        </div>
      )}

      <div className="tx-totals card">
        <div>
          <span className="ps-label">Доходы</span>
          <span className="ps-value tone-pos">+{fmt(totals.inc)}</span>
        </div>
        <div>
          <span className="ps-label">Расходы</span>
          <span className="ps-value">−{fmt(totals.exp)}</span>
        </div>
        <div>
          <span className="ps-label">Итого</span>
          <span className={`ps-value ${totals.inc - totals.exp >= 0 ? 'tone-pos' : 'tone-neg'}`}>{fmt(totals.inc - totals.exp, 'UAH', { sign: true })}</span>
        </div>
      </div>

      {days.length === 0 ? (
        <Empty
          icon={<ArrowLeftRight size={28} />}
          title={data.transactions.length ? 'Ничего не найдено' : 'Операций пока нет'}
          text={data.transactions.length ? 'Попробуйте изменить фильтры.' : 'Записывайте траты кнопкой «+» или отмечайте статьи плана — операции появятся здесь.'}
          action={!data.transactions.length && <Button variant="primary" onClick={() => ui.open({ type: 'tx' })}>Записать операцию</Button>}
        />
      ) : (
        <div className="days">
          <Tip id="tx" title="Операции — реальные движения денег" touch="Смахните операцию вправо — повторить сегодня, влево — изменить или удалить.">
            Оплаты по плану попадают сюда сами. Траты вне плана уменьшают «Свободно» — для частых покупок есть быстрые кнопки на «Обзоре».
          </Tip>
          {days.map(([date, txs]) => {
            const net = txs.reduce((s, t) => s + (t.kind === 'income' ? t.baseAmount : t.kind === 'expense' ? -t.baseAmount : 0), 0);
            return (
              <section key={date} className="day">
                <header className="day-head">
                  <span>{fmtDayHeader(date)}</span>
                  {Math.abs(net) > 0.004 && <span className={net > 0 ? 'tone-pos' : ''}>{fmt(net, 'UAH', { sign: true })}</span>}
                </header>
                <div className="card rows">
                  {txs.map(t => (
                    <TxRow key={t.id} tx={t} category={catMap.get(t.categoryId ?? '')} account={accMap.get(t.accountId)} toAccount={accMap.get(t.toAccountId ?? '')} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
