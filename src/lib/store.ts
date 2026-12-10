import { useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import type { Account, Category, Goal, Installment, Kind, Period, PlanItem, Transaction } from '../db/types';
import type { AppData } from './calc';
import type { Snapshot, TxDraft } from '../db/ops';

/* ───────────── Данные ───────────── */

/** Все данные одним живым запросом — для личного бюджета это тысячи записей, не больше */
export function useAppData(): AppData | null | undefined {
  return useLiveQuery(async () => {
    const settings = await db.settings.get('main');
    if (!settings) return null;
    const [accounts, categories, periods, planItems, transactions, installments, goals] = await Promise.all([
      db.accounts.orderBy('order').toArray(),
      db.categories.orderBy('order').toArray(),
      db.periods.orderBy('start').toArray(),
      db.planItems.toArray(),
      db.transactions.toArray(),
      db.installments.toArray(),
      db.goals.orderBy('order').toArray()
    ]);
    return { settings, accounts, categories, periods, planItems, transactions, installments, goals };
  });
}

/* ───────────── UI-состояние ───────────── */

export type Tab = 'overview' | 'plan' | 'transactions' | 'accounts' | 'settings';

export type SheetState =
  | { type: 'tx'; tx?: Transaction; preset?: Partial<TxDraft> }
  | { type: 'plan'; item?: PlanItem; preset?: Partial<PlanItem> }
  | { type: 'account'; account?: Account }
  | { type: 'balance'; account: Account; balance: number }
  | { type: 'category'; category?: Category; kind: Kind }
  | { type: 'period'; period?: Period }
  | { type: 'periods' }
  | { type: 'reminders' }
  | { type: 'free' }
  | { type: 'forecast' }
  | { type: 'export' }
  | { type: 'compare' }
  | { type: 'available' }
  | { type: 'installment'; installment?: Installment }
  | { type: 'goal'; goal?: Goal }
  | { type: 'goalMoney'; goal: Goal; mode: 'add' | 'take' }
  | { type: 'confirm'; title: string; text: string; confirmLabel: string; danger?: boolean; onConfirm: () => void | Promise<void> };

export interface ToastState {
  id: number;
  text: string;
  undo?: Snapshot;
}

interface UIState {
  tab: Tab;
  sheet: SheetState | null;
  toast: ToastState | null;
}

const initialTab = (): Tab => {
  const h = location.hash.replace('#', '') as Tab;
  return ['overview', 'plan', 'transactions', 'accounts', 'settings'].includes(h) ? h : 'overview';
};

let state: UIState = { tab: initialTab(), sheet: null, toast: null };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
const set = (patch: Partial<UIState>) => {
  state = { ...state, ...patch };
  emit();
};

export function useUI() {
  return useSyncExternalStore(
    l => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state
  );
}

export const ui = {
  setTab(tab: Tab) {
    if (state.tab === tab) return;
    history.replaceState(null, '', `#${tab}`);
    set({ tab });
    window.scrollTo({ top: 0 });
  },
  open(sheet: SheetState) {
    set({ sheet });
  },
  close() {
    set({ sheet: null });
  },
  toast(text: string, undo?: Snapshot) {
    set({ toast: { id: Date.now(), text, undo } });
  },
  hideToast(id: number) {
    if (state.toast?.id === id) set({ toast: null });
  },
  confirm(opts: Omit<Extract<SheetState, { type: 'confirm' }>, 'type'>) {
    set({ sheet: { type: 'confirm', ...opts } });
  }
};
