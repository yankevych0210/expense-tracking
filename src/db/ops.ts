/**
 * Все изменения данных проходят через эти функции — так статусы статей плана,
 * счётчики рассрочек и базовые суммы всегда остаются согласованными.
 */
import { dataTables, db, deleteAllData, SCHEMA_VERSION } from './db';
import type {
  Account,
  BackupFile,
  Category,
  Goal,
  Installment,
  Period,
  PlanItem,
  QuickTemplate,
  Settings,
  Transaction
} from './types';
import { uid } from '../lib/id';
import { accountBalance } from '../lib/calc';
import { disconnectSync } from '../sync/engine';
import { fromBase, planNet, round2, toBase } from '../lib/money';
import { addDays, addMonths, fromISO, MONTHS_NOM, toISO, today } from '../lib/dates';

export async function getSettings(): Promise<Settings> {
  const s = await db.settings.get('main');
  if (!s) throw new Error('Настройки не найдены');
  return s;
}

export async function updateSettings(patch: Partial<Settings>) {
  await db.settings.update('main', patch);
}

/* ───────────── Undo ───────────── */

type TableName = 'accounts' | 'categories' | 'periods' | 'planItems' | 'transactions' | 'installments' | 'goals';
export interface Snapshot {
  put: Partial<Record<TableName, unknown[]>>;
  remove: Partial<Record<TableName, string[]>>;
}

/** Восстанавливает данные из снимка, сделанного перед операцией */
export async function restoreSnapshot(s: Snapshot) {
  await db.transaction('rw', dataTables(), async () => {
    for (const [t, ids] of Object.entries(s.remove)) await db.table(t).bulkDelete(ids as string[]);
    for (const [t, rows] of Object.entries(s.put)) await db.table(t).bulkPut(rows as unknown[]);
  });
}

/* ───────────── Статьи плана ───────────── */

async function recomputePlanStatus(planItemId: string, opts: { forceDone?: boolean } = {}) {
  const item = await db.planItems.get(planItemId);
  if (!item || item.status === 'skipped') return;
  const settings = await getSettings();
  const txs = await db.transactions.where('planItemId').equals(planItemId).toArray();
  const fact = txs.reduce((s, t) => s + t.baseAmount, 0);
  const planned = toBase(planNet(item), item.currency, settings.rates);
  let status: PlanItem['status'] = 'planned';
  if (opts.forceDone || (txs.length > 0 && fact >= planned - 0.5)) status = 'done';
  else if (txs.length > 0) status = 'partial';

  if (status !== item.status) {
    await db.planItems.update(item.id, { status });
    if (item.installmentId) {
      const inst = await db.installments.get(item.installmentId);
      if (inst) {
        const delta = status === 'done' ? 1 : item.status === 'done' ? -1 : 0;
        if (delta) {
          await db.installments.update(inst.id, {
            paymentsDone: Math.max(0, Math.min(inst.paymentsTotal, inst.paymentsDone + delta))
          });
        }
      }
    }
  }
}

export async function savePlanItem(draft: Omit<PlanItem, 'id' | 'createdAt' | 'order' | 'status'> & Partial<Pick<PlanItem, 'id' | 'status' | 'order' | 'createdAt'>>) {
  if (draft.id) {
    await db.planItems.update(draft.id, draft);
    await recomputePlanStatus(draft.id);
    return draft.id;
  }
  const count = await db.planItems.where('periodId').equals(draft.periodId).count();
  const item: PlanItem = { ...draft, id: uid('pi_'), status: 'planned', order: count, createdAt: Date.now() };
  await db.planItems.add(item);
  return item.id;
}

/**
 * Новый порядок статей одного типа в периоде. `visibleIds` — порядок на экране
 * (может быть отфильтрован): перемещённая статья встаёт перед своим новым соседом снизу
 * (или после соседа сверху), остальные сохраняют взаимный порядок. Меняются только сдвинутые.
 */
export async function reorderPlanItems(periodId: string, kind: PlanItem['kind'], visibleIds: string[], movedId: string) {
  await db.transaction('rw', db.planItems, async () => {
    const all = (await db.planItems.where('periodId').equals(periodId).toArray())
      .filter(i => i.kind === kind)
      .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
    const ids = all.map(i => i.id).filter(id => id !== movedId);
    const pos = visibleIds.indexOf(movedId);
    const below = visibleIds[pos + 1];
    const above = visibleIds[pos - 1];
    let at = below ? ids.indexOf(below) : above ? ids.indexOf(above) + 1 : ids.length;
    if (at < 0) at = ids.length;
    ids.splice(at, 0, movedId);
    const byId = new Map(all.map(i => [i.id, i]));
    for (const [order, id] of ids.entries()) {
      if (byId.get(id)?.order !== order) await db.planItems.update(id, { order });
    }
  });
}

/**
 * Отметить статью выполненной: создаётся операция на остаток суммы.
 * Повторное нажатие снимает отметку и удаляет связанные операции.
 * Возвращает снимок для «Отменить».
 */
export async function togglePlanItem(itemId: string, opts: { date?: string } = {}): Promise<Snapshot> {
  const item = await db.planItems.get(itemId);
  if (!item) return { put: {}, remove: {} };
  const settings = await getSettings();
  const linked = await db.transactions.where('planItemId').equals(itemId).toArray();
  const installment = item.installmentId ? await db.installments.get(item.installmentId) : undefined;
  const snap: Snapshot = { put: { planItems: [item], transactions: linked, ...(installment ? { installments: [installment] } : {}) }, remove: {} };

  if (item.status === 'done' || item.status === 'skipped') {
    await db.transaction('rw', db.planItems, db.transactions, db.installments, db.settings, async () => {
      await db.transactions.bulkDelete(linked.map(t => t.id));
      if (item.status === 'skipped') await db.planItems.update(itemId, { status: 'planned' });
      else await recomputePlanStatus(itemId);
    });
    return snap;
  }

  const planned = toBase(planNet(item), item.currency, settings.rates);
  const fact = linked.reduce((s, t) => s + t.baseAmount, 0);
  const remainingBase = Math.max(0, planned - fact);
  const accountId = item.accountId ?? settings.defaultAccountId ?? (await db.accounts.orderBy('order').first())?.id;
  if (!accountId) throw new Error('Сначала добавьте хотя бы один счёт');
  const account = await db.accounts.get(accountId);
  const currency = account?.currency ?? 'UAH';

  const tx: Transaction = {
    id: uid('t_'),
    date: opts.date ?? today(),
    kind: item.kind,
    amount: round2(fromBase(remainingBase, currency, settings.rates)),
    currency,
    baseAmount: round2(remainingBase),
    accountId,
    categoryId: item.categoryId,
    planItemId: item.id,
    createdAt: Date.now()
  };
  await db.transaction('rw', db.planItems, db.transactions, db.installments, db.settings, async () => {
    if (remainingBase > 0.004) await db.transactions.add(tx);
    await recomputePlanStatus(itemId, { forceDone: true });
  });
  snap.remove.transactions = [tx.id];
  return snap;
}

export async function setPlanSkipped(itemId: string, skipped: boolean) {
  await db.planItems.update(itemId, { status: skipped ? 'skipped' : 'planned' });
  if (!skipped) await recomputePlanStatus(itemId);
}

export async function deletePlanItem(itemId: string): Promise<Snapshot> {
  const item = await db.planItems.get(itemId);
  const linked = await db.transactions.where('planItemId').equals(itemId).toArray();
  await db.transaction('rw', db.planItems, db.transactions, async () => {
    await db.planItems.delete(itemId);
    // Реальные операции не удаляем — только отвязываем от плана
    for (const t of linked) await db.transactions.update(t.id, { planItemId: undefined });
  });
  return { put: { planItems: item ? [item] : [], transactions: linked }, remove: {} };
}

/* ───────────── Операции ───────────── */

export type TxDraft = Omit<Transaction, 'id' | 'createdAt' | 'baseAmount'> & { id?: string };

export async function saveTransaction(draft: TxDraft) {
  const settings = await getSettings();
  const prev = draft.id ? await db.transactions.get(draft.id) : undefined;
  const tx: Transaction = {
    ...draft,
    id: draft.id ?? uid('t_'),
    baseAmount: round2(toBase(draft.amount, draft.currency, settings.rates)),
    createdAt: prev?.createdAt ?? Date.now()
  };
  if (tx.kind === 'transfer') {
    tx.categoryId = undefined;
    tx.planItemId = undefined;
  } else {
    tx.toAccountId = undefined;
    tx.toAmount = undefined;
  }
  await db.transaction('rw', db.transactions, db.planItems, db.installments, db.settings, async () => {
    await db.transactions.put(tx);
    if (prev?.planItemId && prev.planItemId !== tx.planItemId) await recomputePlanStatus(prev.planItemId);
    if (tx.planItemId) await recomputePlanStatus(tx.planItemId);
  });
  return tx.id;
}

export async function deleteTransaction(id: string): Promise<Snapshot> {
  const tx = await db.transactions.get(id);
  if (!tx) return { put: {}, remove: {} };
  const item = tx.planItemId ? await db.planItems.get(tx.planItemId) : undefined;
  await db.transaction('rw', db.transactions, db.planItems, db.installments, db.settings, async () => {
    await db.transactions.delete(id);
    if (tx.planItemId) await recomputePlanStatus(tx.planItemId);
  });
  return { put: { transactions: [tx], ...(item ? { planItems: [item] } : {}) }, remove: {} };
}

/* ───────────── Счета ───────────── */

export async function saveAccount(draft: Omit<Account, 'id' | 'createdAt' | 'order' | 'archived'> & Partial<Account>) {
  if (draft.id) {
    await db.accounts.update(draft.id, draft);
    return draft.id;
  }
  const count = await db.accounts.count();
  const a: Account = { archived: false, ...draft, id: uid('a_'), order: count, createdAt: Date.now() };
  await db.accounts.add(a);
  const s = await getSettings();
  if (!s.defaultAccountId) await updateSettings({ defaultAccountId: a.id });
  // Новый счёт создаётся сразу с реальным балансом — уточнять его не нужно
  await markBalanceChecked(a.id);
  return a.id;
}

/** Корректировка баланса: подгоняем стартовый баланс так, чтобы текущий стал `target` */
export async function setAccountBalance(accountId: string, currentBalance: number, target: number) {
  await db.transaction('rw', db.accounts, db.settings, async () => {
    const a = await db.accounts.get(accountId);
    if (!a) return;
    await db.accounts.update(accountId, { initialBalance: round2(a.initialBalance + (target - currentBalance)) });
    await markBalanceChecked(accountId);
  });
}

/* ───────────── Первый запуск: уточнение балансов ───────────── */

/** Отметить, что баланс счёта уточнён (или подтверждён «Верно»). Вне режима первого запуска — ничего */
export async function markBalanceChecked(accountId: string) {
  const s = await db.settings.get('main');
  if (!s?.balanceSetup || s.balanceSetup.done.includes(accountId)) return;
  await db.settings.update('main', { balanceSetup: { done: [...s.balanceSetup.done, accountId] } });
}

/** Закончить (или скрыть) подсказку об уточнении балансов */
export async function finishBalanceSetup() {
  await db.settings.update('main', { balanceSetup: undefined });
}

export async function deleteAccount(id: string) {
  const acc = await db.accounts.get(id);
  if (acc) {
    const { rates } = await getSettings();
    const bal = accountBalance(acc, await db.transactions.toArray());
    await unlinkGoals(id, g => fromBase(toBase(bal, acc.currency, rates), g.currency, rates));
  }
  const used = await db.transactions.filter(t => t.accountId === id || t.toAccountId === id).count();
  if (used > 0) {
    await db.accounts.update(id, { archived: true });
    return 'archived' as const;
  }
  await db.accounts.delete(id);
  const s = await getSettings();
  if (s.defaultAccountId === id) {
    const next = await db.accounts.filter(a => !a.archived).first();
    await updateSettings({ defaultAccountId: next?.id });
  }
  return 'deleted' as const;
}

/* ───────────── Категории ───────────── */

export async function saveCategory(draft: Omit<Category, 'id' | 'order' | 'archived'> & Partial<Category>) {
  if (draft.id) {
    await db.categories.update(draft.id, draft);
    return draft.id;
  }
  const count = await db.categories.where('kind').equals(draft.kind).count();
  const c: Category = { archived: false, ...draft, id: uid('c_'), order: count };
  await db.categories.add(c);
  return c.id;
}

export async function deleteCategory(id: string) {
  const used =
    (await db.transactions.where('categoryId').equals(id).count()) +
    (await db.planItems.filter(p => p.categoryId === id).count());
  if (used > 0) {
    await db.categories.update(id, { archived: true });
    return 'archived' as const;
  }
  await db.categories.delete(id);
  return 'deleted' as const;
}

/* ───────────── Периоды ───────────── */

export interface NewPeriodInput {
  name: string;
  start: string;
  end: string;
  copyFromPeriodId?: string;
  copyRecurring: boolean;
  addInstallments: boolean;
}

export async function createPeriod(input: NewPeriodInput) {
  const period: Period = { id: uid('p_'), name: input.name, start: input.start, end: input.end, createdAt: Date.now() };
  const items: PlanItem[] = [];
  let order = 0;

  if (input.copyRecurring && input.copyFromPeriodId) {
    const src = await db.periods.get(input.copyFromPeriodId);
    const srcItems = (await db.planItems.where('periodId').equals(input.copyFromPeriodId).toArray())
      .filter(i => i.recurring && !i.installmentId)
      .sort((a, b) => a.order - b.order);
    // Сдвигаем сроки на столько же месяцев, на сколько сдвинулось начало периода
    const months = src
      ? (fromISO(input.start).getFullYear() - fromISO(src.start).getFullYear()) * 12 +
        (fromISO(input.start).getMonth() - fromISO(src.start).getMonth())
      : 0;
    for (const i of srcItems) {
      let due = i.dueDate ? addMonths(i.dueDate, months) : undefined;
      if (due && (due < input.start || due > input.end)) due = undefined;
      items.push({ ...i, id: uid('pi_'), periodId: period.id, dueDate: due, status: 'planned', order: order++, createdAt: Date.now() + order });
    }
  }

  if (input.addInstallments) {
    const active = (await db.installments.toArray()).filter(x => x.active && x.paymentsDone < x.paymentsTotal);
    for (const inst of active) items.push(installmentPlanItem(inst, period, order++));
  }

  await db.transaction('rw', db.periods, db.planItems, db.settings, async () => {
    await db.periods.add(period);
    if (items.length) await db.planItems.bulkAdd(items);
    await db.settings.update('main', { activePeriodId: period.id });
  });
  return period.id;
}

function installmentPlanItem(inst: Installment, period: Period, order: number): PlanItem {
  // Ближайшая дата платежа внутри периода
  let due: string | undefined;
  const s = fromISO(period.start);
  for (let k = 0; k < 3; k++) {
    const d = new Date(s.getFullYear(), s.getMonth() + k, 1);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(inst.dayOfMonth, last));
    const iso = toISO(d);
    if (iso >= period.start && iso <= period.end) {
      due = iso;
      break;
    }
  }
  return {
    id: uid('pi_'),
    periodId: period.id,
    kind: 'expense',
    title: `${inst.title} · платёж ${Math.min(inst.paymentsTotal, inst.paymentsDone + 1)}/${inst.paymentsTotal}`,
    amount: inst.payment,
    currency: 'UAH',
    categoryId: inst.categoryId ?? 'c_loans',
    accountId: inst.accountId,
    dueDate: due,
    recurring: false,
    installmentId: inst.id,
    status: 'planned',
    order,
    createdAt: Date.now() + order
  };
}

export async function addInstallmentToPeriod(instId: string, periodId: string) {
  const inst = await db.installments.get(instId);
  const period = await db.periods.get(periodId);
  if (!inst || !period) return;
  const exists = await db.planItems.where('installmentId').equals(instId).filter(i => i.periodId === periodId).count();
  if (exists) return 'exists' as const;
  const count = await db.planItems.where('periodId').equals(periodId).count();
  await db.planItems.add(installmentPlanItem(inst, period, count));
  return 'added' as const;
}

export async function savePeriod(p: Period) {
  await db.periods.put(p);
}

export async function deletePeriod(id: string) {
  const items = await db.planItems.where('periodId').equals(id).toArray();
  await db.transaction('rw', db.periods, db.planItems, db.transactions, db.settings, async () => {
    await db.periods.delete(id);
    await db.planItems.bulkDelete(items.map(i => i.id));
    const ids = new Set(items.map(i => i.id));
    await db.transactions.filter(t => !!t.planItemId && ids.has(t.planItemId)).modify({ planItemId: undefined });
    const s = await db.settings.get('main');
    if (s?.activePeriodId === id) {
      const next = await db.periods.orderBy('start').last();
      await db.settings.update('main', { activePeriodId: next?.id });
    }
  });
}

/** Предложение для следующего периода: начинается сразу после текущего, длится месяц */
export function suggestNextPeriod(p: Period) {
  const start = addDays(p.end, 1);
  const end = addDays(addMonths(start, 1), -1);
  const mid = fromISO(addDays(start, 14));
  return { start, end, name: `${MONTHS_NOM[mid.getMonth()]} ${mid.getFullYear()}` };
}

/* ───────────── Рассрочки ───────────── */

export async function saveInstallment(draft: Omit<Installment, 'id' | 'createdAt'> & { id?: string }) {
  if (draft.id) {
    await db.installments.update(draft.id, draft);
    return draft.id;
  }
  const inst: Installment = { ...draft, id: uid('in_'), createdAt: Date.now() };
  await db.installments.add(inst);
  return inst.id;
}

export async function deleteInstallment(id: string) {
  await db.transaction('rw', db.installments, db.planItems, async () => {
    await db.installments.delete(id);
    await db.planItems.where('installmentId').equals(id).modify({ installmentId: undefined });
  });
}

/* ───────────── Цели накопления ───────────── */

export async function saveGoal(draft: Omit<Goal, 'id' | 'order' | 'createdAt'> & Partial<Pick<Goal, 'id'>>) {
  if (draft.id) {
    await db.goals.update(draft.id, draft);
    return draft.id;
  }
  const count = await db.goals.count();
  const g: Goal = { ...draft, id: uid('g_'), order: count, createdAt: Date.now() };
  await db.goals.add(g);
  return g.id;
}

/** Пополнить (delta > 0) или снять (delta < 0) с цели без привязанного счёта. Ниже нуля не уходит */
export async function adjustGoal(id: string, delta: number): Promise<Snapshot | undefined> {
  const g = await db.goals.get(id);
  if (!g) return;
  await db.goals.update(id, { saved: round2(Math.max(0, g.saved + delta)) });
  return { put: { goals: [g] }, remove: {} };
}

export async function deleteGoal(id: string): Promise<Snapshot> {
  const g = await db.goals.get(id);
  await db.goals.delete(id);
  return { put: g ? { goals: [g] } : {}, remove: {} };
}

/** Счёт удаляется/архивируется — цели, привязанные к нему, переходят на ручной счётчик с его последним балансом */
async function unlinkGoals(accountId: string, lastBalanceInGoal: (g: Goal) => number) {
  const goals = await db.goals.filter(g => g.accountId === accountId).toArray();
  for (const g of goals) await db.goals.update(g.id, { accountId: undefined, saved: round2(Math.max(0, lastBalanceInGoal(g))) });
}

/* ───────────── Резервная копия ───────────── */

export async function exportBackup(): Promise<BackupFile> {
  return {
    app: 'kopilka',
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    settings: await getSettings(),
    accounts: await db.accounts.toArray(),
    categories: await db.categories.toArray(),
    periods: await db.periods.toArray(),
    planItems: await db.planItems.toArray(),
    transactions: await db.transactions.toArray(),
    installments: await db.installments.toArray(),
    goals: await db.goals.toArray()
  };
}

export async function importBackup(data: unknown) {
  const b = data as BackupFile;
  if (!b || b.app !== 'kopilka' || !Array.isArray(b.accounts) || !Array.isArray(b.transactions)) {
    throw new Error('Это не файл резервной копии Копилки');
  }
  if (b.schemaVersion > SCHEMA_VERSION) throw new Error('Файл создан более новой версией приложения');
  await db.transaction('rw', dataTables(), async () => {
    await deleteAllData();
    await db.settings.put({ ...b.settings, onboarded: true, schemaVersion: SCHEMA_VERSION });
    await db.accounts.bulkPut(b.accounts);
    await db.categories.bulkPut(b.categories ?? []);
    await db.periods.bulkPut(b.periods ?? []);
    await db.planItems.bulkPut(b.planItems ?? []);
    await db.transactions.bulkPut(b.transactions);
    await db.installments.bulkPut(b.installments ?? []);
    await db.goals.bulkPut(b.goals ?? []);
  });
}

/**
 * Удалить все данные с ЭТОГО устройства. Синхронизация отключается заранее,
 * поэтому удаление не уходит на другие устройства.
 */
export async function wipeAll() {
  disconnectSync();
  await db.transaction('rw', db.tables, async () => {
    await Promise.all(db.tables.map(t => t.clear()));
  });
}

/** Пересчитать базовые суммы операций по текущим курсам (для валютных счетов) */
export async function recalcBaseAmounts() {
  const s = await getSettings();
  await db.transactions.toCollection().modify(t => {
    t.baseAmount = round2(toBase(t.amount, t.currency, s.rates));
  });
}

/* ───────────── Быстрые траты ───────────── */

export async function saveQuickTemplate(t: Omit<QuickTemplate, 'id'>) {
  const s = await getSettings();
  const list = s.quickTemplates ?? [];
  const dup = list.find(x => x.title === t.title && x.amount === t.amount && x.categoryId === t.categoryId && x.kind === t.kind);
  if (dup) return dup.id;
  const tpl: QuickTemplate = { ...t, id: uid('q_') };
  await updateSettings({ quickTemplates: [...list, tpl] });
  return tpl.id;
}

export async function removeQuickTemplate(id: string) {
  const s = await getSettings();
  await updateSettings({ quickTemplates: (s.quickTemplates ?? []).filter(t => t.id !== id) });
}

export async function moveQuickTemplate(id: string, dir: -1 | 1) {
  const s = await getSettings();
  const list = [...(s.quickTemplates ?? [])];
  const i = list.findIndex(t => t.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  await updateSettings({ quickTemplates: list });
}

/** Записать операцию по шаблону одним касанием. Возвращает снимок для «Отменить». */
export async function recordQuick(t: Omit<QuickTemplate, 'id'>, date = today()): Promise<Snapshot> {
  const s = await getSettings();
  const accountId = t.accountId ?? s.defaultAccountId ?? (await db.accounts.orderBy('order').first())?.id;
  if (!accountId) throw new Error('Сначала добавьте счёт');
  const account = await db.accounts.get(accountId);
  const currency = account?.currency ?? 'UAH';
  const amount = currency === 'UAH' ? t.amount : round2(fromBase(t.amount, currency, s.rates));
  const id = await saveTransaction({ kind: t.kind, amount, currency, accountId, categoryId: t.categoryId, note: t.title, date });
  return { put: {}, remove: { transactions: [id] } };
}

/** Повторить операцию с сегодняшней датой (без привязки к плану) */
export async function repeatTransaction(txId: string): Promise<Snapshot> {
  const tx = await db.transactions.get(txId);
  if (!tx) return { put: {}, remove: {} };
  const id = await saveTransaction({
    kind: tx.kind, amount: tx.amount, currency: tx.currency, accountId: tx.accountId,
    toAccountId: tx.toAccountId, toAmount: tx.toAmount, categoryId: tx.categoryId, note: tx.note, date: today()
  });
  return { put: {}, remove: { transactions: [id] } };
}
