import Dexie, { type EntityTable } from 'dexie';
import type {
  Account,
  Category,
  Installment,
  Period,
  PlanItem,
  Settings,
  Transaction
} from './types';

export const SCHEMA_VERSION = 1;

export class KopilkaDB extends Dexie {
  settings!: EntityTable<Settings, 'id'>;
  accounts!: EntityTable<Account, 'id'>;
  categories!: EntityTable<Category, 'id'>;
  periods!: EntityTable<Period, 'id'>;
  planItems!: EntityTable<PlanItem, 'id'>;
  transactions!: EntityTable<Transaction, 'id'>;
  installments!: EntityTable<Installment, 'id'>;

  constructor() {
    super('kopilka');
    // Индексы — только по полям, по которым реально фильтруем.
    // Новая версия схемы = новый вызов this.version(n) ниже, старые не трогать.
    this.version(1).stores({
      settings: 'id',
      accounts: 'id, order',
      categories: 'id, kind, order',
      periods: 'id, start',
      planItems: 'id, periodId, installmentId',
      transactions: 'id, date, accountId, toAccountId, planItemId, categoryId',
      installments: 'id'
    });
  }
}

export const db = new KopilkaDB();

/** Запросить постоянное хранилище, чтобы браузер не чистил данные */
export async function requestPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    /* не критично */
  }
}
