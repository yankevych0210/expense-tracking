import type { Category, Kind, QuickTemplate, Transaction } from '../db/types';
import { addDays, today } from './dates';

export interface QuickItem extends Omit<QuickTemplate, 'id'> {
  /** id закреплённого шаблона; нет — это автоподсказка из истории */
  id?: string;
  uses?: number;
}

const key = (t: { kind: Kind; title: string; amount: number; categoryId?: string }) =>
  `${t.kind}|${t.title.trim().toLowerCase()}|${Math.round(t.amount)}|${t.categoryId ?? ''}`;

/**
 * Автоподсказки: операции вне плана, повторявшиеся ≥2 раз за 90 дней
 * с тем же названием, суммой и категорией. Сортировка — по частоте, затем по свежести.
 */
export function suggestQuick(txs: Transaction[], categories: Category[], pinned: QuickTemplate[], limit = 6): QuickItem[] {
  const since = addDays(today(), -90);
  const catName = new Map(categories.map(c => [c.id, c.name]));
  const pinnedKeys = new Set(pinned.map(key));
  const groups = new Map<string, QuickItem & { last: string }>();

  for (const t of txs) {
    if (t.kind === 'transfer' || t.planItemId || t.date < since || t.currency !== 'UAH') continue;
    const title = (t.note || catName.get(t.categoryId ?? '') || '').trim();
    if (!title) continue;
    const item = { kind: t.kind, title, amount: t.amount, categoryId: t.categoryId, accountId: t.accountId };
    const k = key(item);
    if (pinnedKeys.has(k)) continue;
    const g = groups.get(k);
    if (g) {
      g.uses = (g.uses ?? 0) + 1;
      if (t.date > g.last) {
        g.last = t.date;
        g.accountId = t.accountId;
      }
    } else groups.set(k, { ...item, uses: 1, last: t.date });
  }

  return [...groups.values()]
    .filter(g => (g.uses ?? 0) >= 2)
    .sort((a, b) => (b.uses ?? 0) - (a.uses ?? 0) || b.last.localeCompare(a.last))
    .slice(0, limit)
    .map(({ last: _last, ...rest }) => rest);
}

/** Категории в порядке частоты использования за 60 дней; неиспользованные — в исходном порядке */
export function rankCategories(categories: Category[], txs: Transaction[]): Category[] {
  const since = addDays(today(), -60);
  const count = new Map<string, number>();
  for (const t of txs) if (t.categoryId && t.date >= since) count.set(t.categoryId, (count.get(t.categoryId) ?? 0) + 1);
  return [...categories].sort((a, b) => (count.get(b.id) ?? 0) - (count.get(a.id) ?? 0) || a.order - b.order);
}
