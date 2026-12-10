import Dexie, { type EntityTable } from 'dexie';
import type {
  Account,
  Category,
  Goal,
  Installment,
  Period,
  PlanItem,
  Settings,
  Transaction
} from './types';

/** Версия формата резервной копии (не путать с версией IndexedDB ниже) */
export const SCHEMA_VERSION = 2;

/** Таблицы с данными пользователя — их синхронизируем, экспортируем и очищаем */
export const DATA_TABLES = ['settings', 'accounts', 'categories', 'periods', 'planItems', 'transactions', 'installments', 'goals'] as const;
export type DataTable = (typeof DATA_TABLES)[number];

/** Локальное изменение, ещё не отправленное на сервер синхронизации */
export interface OutboxEntry {
  /** `${table}:${id}` — одна запись на объект, последняя правка побеждает */
  key: string;
  table: DataTable;
  id: string;
  ts: number;
}

/** Время последней правки объекта (локальной или пришедшей) — для «последняя запись побеждает» */
export interface VersionEntry {
  key: string;
  ts: number;
}

export class KopilkaDB extends Dexie {
  settings!: EntityTable<Settings, 'id'>;
  accounts!: EntityTable<Account, 'id'>;
  categories!: EntityTable<Category, 'id'>;
  periods!: EntityTable<Period, 'id'>;
  planItems!: EntityTable<PlanItem, 'id'>;
  transactions!: EntityTable<Transaction, 'id'>;
  installments!: EntityTable<Installment, 'id'>;
  goals!: EntityTable<Goal, 'id'>;
  outbox!: EntityTable<OutboxEntry, 'key'>;
  versions!: EntityTable<VersionEntry, 'key'>;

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
    // v2: синхронизация — очередь исходящих изменений и версии объектов
    this.version(2).stores({
      outbox: 'key, ts',
      versions: 'key'
    });
    // v3: цели накопления
    this.version(3).stores({
      goals: 'id, order'
    });
  }
}

export const db = new KopilkaDB();

export const dataTables = () => DATA_TABLES.map(t => db.table(t));

/**
 * Удалить все данные пользователя через bulkDelete (а не clear()),
 * чтобы хуки синхронизации увидели удаления. Служебные таблицы не трогаем.
 */
export async function deleteAllData() {
  for (const t of dataTables()) {
    const keys = await t.toCollection().primaryKeys();
    if (keys.length) await t.bulkDelete(keys);
  }
}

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
