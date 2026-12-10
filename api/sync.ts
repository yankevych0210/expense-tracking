/**
 * Сервер синхронизации — «немой почтовый ящик» для зашифрованных блоков.
 *
 * Не знает ни сумм, ни названий, ни пользователей: только идентификатор
 * пространства (производный от кода синхронизации), непрозрачные ключи объектов
 * и шифротекст. Хранит журнал изменений с порядковыми номерами; для каждого
 * объекта в журнале остаётся только последняя версия (компактификация).
 *
 * Прод: функция Vercel + Upstash Redis (переменные KV_REST_API_URL/KV_REST_API_TOKEN
 * или UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN). В dev/preview тот же код
 * подключается в vite.config.ts с хранилищем в памяти.
 *
 * Файл намеренно без импортов — функция Vercel собирается из него одного.
 */

declare const process: { env: Record<string, string | undefined> };

export interface PushItem {
  k: string;
  b: string;
}
export interface SyncRequest {
  space: string;
  device: string;
  since: number;
  push: PushItem[];
}
export interface Change {
  s: number;
  d: string;
  k: string;
  b: string;
}
export interface SyncResponse {
  cursor: number;
  changes: Change[];
  more: boolean;
}

export interface SyncStore {
  /** Записать изменения (каждому — следующий порядковый номер) */
  append(space: string, device: string, items: PushItem[]): Promise<void>;
  /** Изменения с номером > since, по возрастанию, не больше limit */
  read(space: string, since: number, limit: number): Promise<Change[]>;
}

export const PAGE = 500;
const MAX_PUSH = 200;
const MAX_BLOB = 64 * 1024;
const MAX_BODY = 4 * 1024 * 1024;

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string
  ) {
    super(code);
  }
}

function validate(body: unknown): SyncRequest {
  const r = body as SyncRequest;
  const ok =
    r &&
    typeof r.space === 'string' &&
    /^[0-9a-f]{64}$/.test(r.space) &&
    typeof r.device === 'string' &&
    /^[a-z0-9]{6,40}$/.test(r.device) &&
    Number.isSafeInteger(r.since) &&
    r.since >= 0 &&
    Array.isArray(r.push) &&
    r.push.length <= MAX_PUSH &&
    r.push.every(
      p =>
        p &&
        typeof p.k === 'string' &&
        /^[0-9a-f]{32}$/.test(p.k) &&
        typeof p.b === 'string' &&
        p.b.length <= MAX_BLOB &&
        /^[A-Za-z0-9+/=]+$/.test(p.b)
    );
  if (!ok) throw new HttpError(400, 'bad_request');
  return r;
}

export async function handleSync(body: unknown, store: SyncStore): Promise<SyncResponse> {
  const r = validate(body);
  if (r.push.length) await store.append(r.space, r.device, r.push);
  const changes = await store.read(r.space, r.since, PAGE);
  return {
    cursor: changes.length ? changes[changes.length - 1].s : r.since,
    changes,
    more: changes.length === PAGE
  };
}

/* ───────────── Хранилище в памяти (dev / preview / тесты) ───────────── */

export class MemoryStore implements SyncStore {
  private spaces = new Map<string, { seq: number; log: Map<string, Change> }>();

  async append(space: string, device: string, items: PushItem[]) {
    let sp = this.spaces.get(space);
    if (!sp) this.spaces.set(space, (sp = { seq: 0, log: new Map() }));
    for (const it of items) {
      sp.log.delete(it.k); // Map хранит порядок вставки → журнал остаётся упорядоченным
      sp.log.set(it.k, { s: ++sp.seq, d: device, k: it.k, b: it.b });
    }
  }

  async read(space: string, since: number, limit: number) {
    const sp = this.spaces.get(space);
    if (!sp) return [];
    const out: Change[] = [];
    for (const c of sp.log.values()) {
      if (c.s > since) out.push(c);
      if (out.length >= limit) break;
    }
    return out;
  }
}

/* ───────────── Upstash Redis (прод) ───────────── */

// Атомарно: номер, удаление прежней версии объекта из журнала, запись новой.
const APPEND_LUA = `
local device = ARGV[1]
for i = 2, #ARGV, 2 do
  local k = ARGV[i]
  local seq = redis.call('INCR', KEYS[1])
  local member = seq .. '|' .. device .. '|' .. k .. '|' .. ARGV[i + 1]
  local old = redis.call('HGET', KEYS[3], k)
  if old then redis.call('ZREM', KEYS[2], old) end
  redis.call('ZADD', KEYS[2], seq, member)
  redis.call('HSET', KEYS[3], k, member)
end
for j = 1, 3 do redis.call('EXPIRE', KEYS[j], 34560000) end
return 1
`;

export class RedisStore implements SyncStore {
  constructor(
    private url: string,
    private token: string
  ) {}

  private async cmd(args: (string | number)[]): Promise<unknown> {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args)
    });
    const json = (await res.json()) as { result?: unknown; error?: string };
    if (!res.ok || json.error) throw new Error(json.error ?? `redis ${res.status}`);
    return json.result;
  }

  private keys(space: string) {
    return [`ks:${space}:seq`, `ks:${space}:log`, `ks:${space}:latest`];
  }

  async append(space: string, device: string, items: PushItem[]) {
    const args: string[] = [device];
    for (const it of items) args.push(it.k, it.b);
    await this.cmd(['EVAL', APPEND_LUA, 3, ...this.keys(space), ...args]);
  }

  async read(space: string, since: number, limit: number) {
    const res = (await this.cmd([
      'ZRANGEBYSCORE',
      this.keys(space)[1],
      `(${since}`,
      '+inf',
      'LIMIT',
      0,
      limit
    ])) as string[];
    return res.map(member => {
      const [s, d, k, b] = member.split('|');
      return { s: Number(s), d, k, b };
    });
  }
}

function redisFromEnv(): SyncStore | null {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? new RedisStore(url, token) : null;
}

/* ───────────── HTTP ───────────── */

/**
 * Нативные приложения (Capacitor) открывают тот же код с адреса capacitor://localhost (iOS)
 * и https://localhost (Android) — им разрешаем запросы. Остальным сайтам — нет.
 * Сервер всё равно видит только шифротекст.
 */
const NATIVE_ORIGINS = new Set(['capacitor://localhost', 'https://localhost', 'http://localhost']);

function cors(req: Request): Record<string, string> {
  const origin = req.headers.get('origin');
  if (!origin || !NATIVE_ORIGINS.has(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}

export async function respond(req: Request, store: SyncStore | null): Promise<Response> {
  const extra = cors(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: extra });
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra }
    });
  if (req.method !== 'POST') return json({ ok: !!store }, store ? 200 : 503);
  if (!store) return json({ error: 'not_configured' }, 503);
  try {
    const text = await req.text();
    if (text.length > MAX_BODY) throw new HttpError(413, 'too_large');
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw new HttpError(400, 'bad_json');
    }
    return json(await handleSync(body, store));
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.code }, e.status);
    console.error(e);
    return json({ error: 'server_error' }, 500);
  }
}

export function POST(req: Request) {
  return respond(req, redisFromEnv());
}

export function GET(req: Request) {
  return respond(req, redisFromEnv());
}

export function OPTIONS(req: Request) {
  return respond(req, null);
}
