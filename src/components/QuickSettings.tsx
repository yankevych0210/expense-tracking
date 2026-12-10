import { useMemo } from 'react';
import { ArrowDown, ArrowUp, Pin, Plus, X } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { fmt } from '../lib/money';
import { suggestQuick } from '../lib/quick';
import { moveQuickTemplate, removeQuickTemplate, saveQuickTemplate } from '../db/ops';
import { CatBadge, IconButton, SectionTitle } from './ui';

/** Управление быстрыми тратами в настройках */
export function QuickSettings() {
  const { data } = useApp();
  const pinned = data.settings.quickTemplates ?? [];
  const catMap = useMemo(() => new Map(data.categories.map(c => [c.id, c])), [data.categories]);
  const suggested = useMemo(() => suggestQuick(data.transactions, data.categories, pinned, 8), [data.transactions, data.categories, pinned]);

  return (
    <section className="card">
      <SectionTitle
        action={
          <button type="button" className="link-btn" onClick={() => ui.open({ type: 'tx' })}>
            <Plus size={15} /> Создать
          </button>
        }
      >
        Быстрые траты
      </SectionTitle>
      <p className="card-text">
        Записываются одним касанием с главного экрана. Чтобы добавить свою — запишите операцию и включите «Закрепить в быстрых тратах».
      </p>

      {pinned.length > 0 && (
        <div className="list">
          {pinned.map((t, i) => {
            const c = catMap.get(t.categoryId ?? '');
            return (
              <div key={t.id} className="tpl-row">
                <CatBadge emoji={c?.emoji} color={c?.color} size={32} />
                <span className="tpl-main">
                  <span>{t.title}</span>
                  <span>
                    {t.kind === 'income' ? '+' : ''}
                    {fmt(t.amount)}
                    {c ? ` · ${c.name}` : ''}
                  </span>
                </span>
                <span className="tpl-btns">
                  <IconButton label="Выше" disabled={i === 0} onClick={() => moveQuickTemplate(t.id, -1)}>
                    <ArrowUp size={16} />
                  </IconButton>
                  <IconButton label="Ниже" disabled={i === pinned.length - 1} onClick={() => moveQuickTemplate(t.id, 1)}>
                    <ArrowDown size={16} />
                  </IconButton>
                  <IconButton label="Убрать" onClick={() => removeQuickTemplate(t.id).then(() => ui.toast('Убрано из быстрых трат'))}>
                    <X size={17} />
                  </IconButton>
                </span>
              </div>
            );
          })}
        </div>
      )}

      {suggested.length > 0 && (
        <>
          <div className="tpl-sub">Часто повторяются</div>
          <div className="list">
            {suggested.map(q => {
              const c = catMap.get(q.categoryId ?? '');
              return (
                <div key={`${q.title}${q.amount}${q.categoryId}`} className="tpl-row">
                  <CatBadge emoji={c?.emoji} color={c?.color} size={32} />
                  <span className="tpl-main">
                    <span>{q.title}</span>
                    <span>
                      {fmt(q.amount)} · {q.uses}× за 90 дней
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn btn-soft btn-sm"
                    onClick={async () => {
                      const { uses: _u, id: _id, ...tpl } = q;
                      await saveQuickTemplate(tpl);
                      ui.toast('Закреплено');
                    }}
                  >
                    <Pin size={14} /> Закрепить
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}

      {pinned.length === 0 && suggested.length === 0 && <div className="soft-empty">Пока пусто — частые траты появятся здесь сами.</div>}
    </section>
  );
}
