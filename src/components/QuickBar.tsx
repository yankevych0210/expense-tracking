import { useMemo, useState } from 'react';
import { Plus, Zap } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { fmt } from '../lib/money';
import { suggestQuick, type QuickItem } from '../lib/quick';
import { recordQuick } from '../db/ops';
import { CategoryIcon } from '../lib/icons';

/** Полоса быстрых трат: закреплённые шаблоны + частые траты из истории. Одно касание = операция. */
export function QuickBar({ onDone, compact }: { onDone?: () => void; compact?: boolean }) {
  const { data } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const pinned = data.settings.quickTemplates ?? [];
  const catMap = useMemo(() => new Map(data.categories.map(c => [c.id, c])), [data.categories]);
  const suggested = useMemo(
    () => suggestQuick(data.transactions, data.categories, pinned, Math.max(2, 8 - pinned.length)),
    [data.transactions, data.categories, pinned]
  );
  const items: QuickItem[] = [...pinned, ...suggested];

  const record = async (q: QuickItem, k: string) => {
    if (busy) return;
    setBusy(k);
    try {
      const snap = await recordQuick(q);
      navigator.vibrate?.(12);
      onDone?.();
      ui.toast(`${q.kind === 'income' ? 'Доход' : 'Записано'}: ${q.title} ${fmt(q.kind === 'income' ? q.amount : -q.amount)}`, snap);
    } catch (e) {
      ui.toast(e instanceof Error ? e.message : 'Не получилось');
    } finally {
      setTimeout(() => setBusy(null), 350);
    }
  };

  if (items.length === 0) {
    if (compact) return null;
    return (
      <button type="button" className="quick-empty" onClick={() => ui.open({ type: 'tx' })}>
        <Zap size={16} />
        <span>
          <strong>Быстрые траты.</strong> Частые покупки появятся здесь сами — или закрепите свою при записи операции.
        </span>
      </button>
    );
  }

  return (
    <div className={`quick${compact ? ' is-compact' : ''}`} role="group" aria-label="Быстрые траты">
      {!compact && (
        <div className="quick-head">
          <span>
            <Zap size={14} /> Быстро записать
          </span>
          <button type="button" className="link-btn small" onClick={() => ui.setTab('settings')}>
            Настроить
          </button>
        </div>
      )}
      <div className="quick-row">
        {items.map((q, i) => {
          const k = q.id ?? `s${i}`;
          const c = catMap.get(q.categoryId ?? '');
          return (
            <button
              key={k}
              type="button"
              className={`quick-chip${q.id ? '' : ' is-suggested'}${busy === k ? ' is-busy' : ''}`}
              style={{ '--c': c?.color ?? '#8d9894' } as React.CSSProperties}
              onClick={() => record(q, k)}
              title={q.id ? 'Записать одним касанием' : `Частая трата (${q.uses}×) — записать одним касанием`}
            >
              <span className="quick-emoji" aria-hidden="true">
                <CategoryIcon category={c} size={18} />
              </span>
              <span className="quick-text">
                <span className="quick-title">{q.title}</span>
                <span className={`quick-amount${q.kind === 'income' ? ' tone-pos' : ''}`}>
                  {q.kind === 'income' ? '+' : ''}
                  {fmt(q.amount)}
                </span>
              </span>
            </button>
          );
        })}
        {!compact && (
          <button type="button" className="quick-chip quick-more" onClick={() => ui.open({ type: 'tx' })} aria-label="Другая операция">
            <Plus size={18} />
          </button>
        )}
      </div>
    </div>
  );
}
