/**
 * Синхронизация между устройствами: сквозное шифрование, без аккаунтов.
 *
 * Как это работает:
 * 1. Хуки Dexie на таблицах данных замечают каждое локальное изменение и после
 *    успешного завершения транзакции кладут `table:id` в очередь `outbox`
 *    и время правки в `versions`.
 * 2. syncNow() шифрует текущее состояние объектов из очереди (null = удалён),
 *    отправляет их и в том же запросе получает чужие изменения после `lastSeq`.
 * 3. Чужое изменение применяется, если оно новее локального
 *    («последняя запись побеждает» по времени правки, на уровне объекта).
 *
 * Настройки (`kopilka.sync` в localStorage) — только на этом устройстве:
 * код синхронизации, id устройства, курсор журнала.
 */
import { useSyncExternalStore } from 'react';
import Dexie, { type Transaction } from 'dexie';
import { apiBase } from '../lib/native';
import { DATA_TABLES, type DataTable, db, type OutboxEntry } from '../db/db';
import type { Settings } from '../db/types';
import { deriveKeys, formatCode, generateSecret, normalizeCode, objectKey, open, seal, type SyncKeys } from './crypto';

const STORAGE_KEY = 'kopilka.sync';
const ENDPOINT = `${apiBase}/api/sync`;
const PUSH_BATCH = 200;
const DEBOUNCE_MS = 1500;
const INTERVAL_MS = 60_000;

interface SyncConfig {
  secret: string;
  device: string;
  /** Номер последнего полученного изменения в журнале сервера */
  lastSeq: number;
  /** Самое позднее время правки, которое мы видели (для монотонных часов) */
  maxTs: number;
  lastSyncAt?: number;
}

interface Envelope {
  t: DataTable;
  i: string;
  d: unknown | null;
  ts: number;
}

interface ServerChange {
  s: number;
  d: string;
  k: string;
  b: string;
}

export interface SyncStatus {
  enabled: boolean;
  syncing: boolean;
  lastSyncAt?: number;
  error?: string;
  /** Нет сети — не ошибка, просто ждём */
  offline: boolean;
}

/* ───────────── Конфигурация и статус ───────────── */

function loadConfig(): SyncConfig | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const c = raw ? (JSON.parse(raw) as SyncConfig) : null;
    return c && normalizeCode(c.secret) ? c : null;
  } catch {
    return null;
  }
}

let cfg: SyncConfig | null = typeof localStorage === 'undefined' ? null : loadConfig();

function saveConfig() {
  if (cfg) localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  else localStorage.removeItem(STORAGE_KEY);
}

let status: SyncStatus = { enabled: !!cfg, syncing: false, lastSyncAt: cfg?.lastSyncAt, offline: false };
const listeners = new Set<() => void>();
function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch };
  listeners.forEach(l => l());
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    l => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => status
  );
}

export const syncEnabled = () => !!cfg;
export const syncCode = () => (cfg ? formatCode(cfg.secret) : '');
export const syncSecret = () => cfg?.secret ?? '';

let lastTs = 0;
/** Монотонное время правки: не меньше уже виденных чужих правок */
function nextTs() {
  lastTs = Math.max(Date.now(), lastTs + 1, (cfg?.maxTs ?? 0) + 1);
  return lastTs;
}

/* ───────────── Отслеживание локальных изменений ───────────── */

const REMOTE = '__kopilkaRemote';
type MarkedTx = Transaction & { [REMOTE]?: boolean };
const pending = new WeakMap<object, Map<string, { table: DataTable; id: string }>>();

function track(table: DataTable, id: unknown, trans: Transaction | undefined) {
  if (!cfg || typeof id !== 'string') return;
  const tx = (trans && typeof (trans as MarkedTx).on === 'function' ? trans : Dexie.currentTransaction) as MarkedTx | null;
  if (tx?.[REMOTE] || (Dexie.currentTransaction as MarkedTx | null)?.[REMOTE]) return;
  const key = `${table}:${id}`;
  if (!tx) {
    void enqueue([{ key, table, id }]);
    return;
  }
  let set = pending.get(tx);
  if (!set) {
    const s = new Map<string, { table: DataTable; id: string }>();
    pending.set(tx, s);
    set = s;
    // Пишем в очередь только после фиксации транзакции: при откате изменения не было
    tx.on('complete', () => {
      void enqueue([...s].map(([k, v]) => ({ key: k, ...v })));
    });
  }
  set.set(key, { table, id });
}

async function enqueue(items: { key: string; table: DataTable; id: string }[]) {
  if (!cfg || !items.length) return;
  const ts = nextTs();
  await Dexie.ignoreTransaction(() =>
    db.transaction('rw', db.outbox, db.versions, async () => {
      await db.outbox.bulkPut(items.map(i => ({ ...i, ts })));
      await db.versions.bulkPut(items.map(i => ({ key: i.key, ts })));
    })
  );
  scheduleSync();
}

for (const name of DATA_TABLES) {
  const t = db.table(name);
  t.hook('creating', function (primKey, obj, trans) {
    track(name, (obj as { id?: string }).id ?? primKey, trans);
  });
  t.hook('updating', function (_mods, primKey, _obj, trans) {
    track(name, primKey, trans);
  });
  t.hook('deleting', function (primKey, _obj, trans) {
    track(name, primKey, trans);
  });
}

/* ───────────── Сеть ───────────── */

class SyncError extends Error {
  constructor(
    message: string,
    public offline = false
  ) {
    super(message);
  }
}

interface ServerResponse {
  cursor: number;
  changes: ServerChange[];
  more: boolean;
}

async function call(space: string, device: string, since: number, push: { k: string; b: string }[]): Promise<ServerResponse> {
  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ space, device, since, push }),
      cache: 'no-store'
    });
  } catch {
    throw new SyncError('Нет связи с сервером', true);
  }
  if (res.status === 503) throw new SyncError('Сервер синхронизации ещё не настроен');
  if (!res.ok) throw new SyncError(`Сервер ответил ошибкой ${res.status}`);
  const json = (await res.json().catch(() => null)) as ServerResponse | null;
  if (!json || !Array.isArray(json.changes)) throw new SyncError('Непонятный ответ сервера');
  return json;
}

async function decryptAll(keys: SyncKeys, device: string | null, changes: ServerChange[]): Promise<Envelope[]> {
  const out: Envelope[] = [];
  for (const c of changes) {
    if (device && c.d === device) continue; // наше собственное изменение
    try {
      const env = await open<Envelope>(keys, c.k, c.b);
      if ((DATA_TABLES as readonly string[]).includes(env.t) && typeof env.i === 'string' && typeof env.ts === 'number') {
        out.push(env);
      }
    } catch {
      /* блок не расшифровался — не наш формат или повреждён; пропускаем */
    }
  }
  return out;
}

/** Настройки синхронизируются, но тема и выбранный период — у каждого устройства свои */
async function mergeSettings(remote: Settings): Promise<Settings> {
  const local = await db.settings.get('main');
  return local ? { ...remote, theme: local.theme, activePeriodId: local.activePeriodId } : remote;
}

/** Применить чужие изменения: объект меняем, только если правка новее нашей */
async function applyRemote(envs: Envelope[]) {
  if (!envs.length) return;
  let maxTs = cfg?.maxTs ?? 0;
  await db.transaction('rw', [...DATA_TABLES.map(t => db.table(t)), db.versions], async tx => {
    (tx as MarkedTx)[REMOTE] = true;
    for (const e of envs) {
      maxTs = Math.max(maxTs, e.ts);
      const key = `${e.t}:${e.i}`;
      const v = await db.versions.get(key);
      if (v && v.ts >= e.ts) continue;
      const table = db.table(e.t);
      if (e.d === null) await table.delete(e.i);
      else await table.put(e.t === 'settings' ? await mergeSettings(e.d as Settings) : e.d);
      await db.versions.put({ key, ts: e.ts });
    }
  });
  if (cfg) cfg.maxTs = maxTs;
}

/* ───────────── Цикл синхронизации ───────────── */

let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;

export function scheduleSync(delay = DEBOUNCE_MS) {
  if (!cfg) return;
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), delay);
}

export function syncNow(): Promise<void> {
  if (!cfg) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    setStatus({ syncing: true });
    try {
      do {
        again = false;
        await syncOnce();
      } while (again && cfg);
      if (cfg) {
        cfg.lastSyncAt = Date.now();
        saveConfig();
      }
      setStatus({ syncing: false, error: undefined, offline: false, lastSyncAt: cfg?.lastSyncAt });
    } catch (e) {
      const err = e instanceof SyncError ? e : new SyncError('Не удалось синхронизировать');
      if (!(e instanceof SyncError)) console.error(e);
      setStatus({ syncing: false, error: err.offline ? undefined : err.message, offline: err.offline });
    } finally {
      running = null;
    }
  })();
  return running;
}

async function syncOnce() {
  for (let round = 0; round < 50 && cfg; round++) {
    const c = cfg;
    const keys = await deriveKeys(c.secret);
    const batch: OutboxEntry[] = await db.outbox.orderBy('ts').limit(PUSH_BATCH).toArray();
    const push = [];
    for (const o of batch) {
      const d = (await db.table(o.table).get(o.id)) ?? null;
      const k = await objectKey(keys, o.table, o.id);
      push.push({ k, b: await seal(keys, k, { t: o.table, i: o.id, d, ts: o.ts } satisfies Envelope) });
    }
    const res = await call(keys.space, c.device, c.lastSeq, push);
    if (cfg !== c) return; // отключили, пока шёл запрос

    // Убираем из очереди отправленное, если объект не успели снова изменить
    await db.transaction('rw', db.outbox, async () => {
      for (const o of batch) {
        const cur = await db.outbox.get(o.key);
        if (cur && cur.ts === o.ts) await db.outbox.delete(o.key);
      }
    });
    await applyRemote(await decryptAll(keys, c.device, res.changes));
    c.lastSeq = res.cursor;
    saveConfig();

    if (!res.more && (await db.outbox.count()) === 0) return;
  }
}

/* ───────────── Подключение и отключение ───────────── */

function newDeviceId() {
  return [...crypto.getRandomValues(new Uint8Array(10))].map(b => (b % 36).toString(36)).join('');
}

/** Включить синхронизацию на этом устройстве с новым кодом и выгрузить все данные */
export async function createSync(): Promise<string> {
  const secret = generateSecret();
  const keys = await deriveKeys(secret);
  const device = newDeviceId();
  await call(keys.space, device, 0, []); // проверка, что сервер доступен
  cfg = { secret, device, lastSeq: 0, maxTs: 0 };
  saveConfig();
  const ts = nextTs();
  await db.transaction('rw', [db.outbox, db.versions, ...DATA_TABLES.map(t => db.table(t))], async () => {
    await db.outbox.clear();
    await db.versions.clear();
    for (const t of DATA_TABLES) {
      const ids = (await db.table(t).toCollection().primaryKeys()) as string[];
      const items = ids.map(id => ({ key: `${t}:${id}`, table: t, id }));
      await db.outbox.bulkPut(items.map(i => ({ ...i, ts })));
      await db.versions.bulkPut(items.map(i => ({ key: i.key, ts })));
    }
  });
  setStatus({ enabled: true, error: undefined, offline: false });
  await syncNow();
  if (status.error) {
    const msg = status.error;
    disconnectSync();
    throw new Error(msg);
  }
  return formatCode(secret);
}

/**
 * Подключиться по коду с другого устройства. Данные этого устройства
 * заменяются данными из синхронизации.
 */
export async function joinSync(input: string): Promise<void> {
  const secret = normalizeCode(input);
  if (!secret) throw new Error('Код состоит из 24 символов — проверьте, всё ли введено');
  const keys = await deriveKeys(secret);
  const device = newDeviceId();
  let since = 0;
  const all: ServerChange[] = [];
  for (;;) {
    const res = await call(keys.space, device, since, []);
    all.push(...res.changes);
    since = res.cursor;
    if (!res.more) break;
  }
  const envs = await decryptAll(keys, null, all);
  if (!envs.some(e => e.t === 'settings' && e.d)) {
    throw new Error('По этому коду ничего не найдено. Проверьте код или включите синхронизацию на другом устройстве');
  }
  const theme = (await db.settings.get('main'))?.theme;
  let maxTs = 0;
  await db.transaction('rw', [...DATA_TABLES.map(t => db.table(t)), db.versions, db.outbox], async tx => {
    (tx as MarkedTx)[REMOTE] = true;
    for (const t of DATA_TABLES) await db.table(t).clear();
    await db.outbox.clear();
    await db.versions.clear();
    // Журнал упорядочен по номеру, а для каждого объекта в нём только последняя версия
    for (const e of envs) {
      maxTs = Math.max(maxTs, e.ts);
      if (e.d !== null) {
        const d = e.t === 'settings' && theme ? { ...(e.d as Settings), theme } : e.d;
        await db.table(e.t).put(d);
      }
      await db.versions.put({ key: `${e.t}:${e.i}`, ts: e.ts });
    }
  });
  cfg = { secret, device, lastSeq: since, maxTs, lastSyncAt: Date.now() };
  saveConfig();
  setStatus({ enabled: true, error: undefined, offline: false, lastSyncAt: cfg.lastSyncAt });
}

/** Отключить синхронизацию на этом устройстве. Данные остаются */
export function disconnectSync() {
  cfg = null;
  clearTimeout(timer);
  saveConfig();
  setStatus({ enabled: false, syncing: false, error: undefined, offline: false, lastSyncAt: undefined });
  void db.outbox.clear().catch(() => {});
}

/* ───────────── Автозапуск ───────────── */

let started = false;
/** Синхронизировать при запуске, возвращении в приложение, появлении сети и раз в минуту */
export function startSync() {
  if (started) return;
  started = true;
  void syncNow();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void syncNow();
  });
  window.addEventListener('online', () => void syncNow());
  setInterval(() => {
    if (document.visibilityState === 'visible') void syncNow();
  }, INTERVAL_MS);
}
