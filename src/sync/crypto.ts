/**
 * Криптография синхронизации. Всё шифруется на устройстве, сервер видит только
 * случайные идентификаторы и зашифрованные блоки.
 *
 * Код синхронизации (120 бит случайности) → HKDF →
 *   space  — идентификатор «пространства» на сервере (SHA-256-подобная строка);
 *   enc    — ключ AES-GCM для содержимого;
 *   idx    — ключ HMAC, из которого получаются непрозрачные ключи объектов.
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const SECRET_BYTES = 15; // 120 бит → 24 символа base32
export const CODE_LENGTH = 24;

const enc = new TextEncoder();
const dec = new TextDecoder();

function toBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function fromBase32(s: string): Uint8Array<ArrayBuffer> {
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const ch of s) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) throw new Error('bad char');
    value = (value << 5) | v;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

/** Новый код синхронизации без разделителей */
export function generateSecret(): string {
  return toBase32(crypto.getRandomValues(new Uint8Array(SECRET_BYTES)));
}

/**
 * Привести введённый код к каноническому виду: регистр, пробелы, дефисы,
 * похожие символы (0→O, 1→I, 8→B). null — если код неверной длины.
 */
export function normalizeCode(input: string): string | null {
  const s = input
    .toUpperCase()
    .replace(/0/g, 'O')
    .replace(/1/g, 'I')
    .replace(/8/g, 'B')
    .replace(/[^A-Z2-7]/g, '');
  return s.length === CODE_LENGTH ? s : null;
}

/** XXXX-XXXX-… для показа */
export function formatCode(secret: string): string {
  return secret.match(/.{1,4}/g)?.join('-') ?? secret;
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromB64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface SyncKeys {
  space: string;
  enc: CryptoKey;
  idx: CryptoKey;
}

const cache = new Map<string, Promise<SyncKeys>>();

export function deriveKeys(secret: string): Promise<SyncKeys> {
  let p = cache.get(secret);
  if (!p) {
    p = derive(secret);
    cache.set(secret, p);
  }
  return p;
}

async function derive(secret: string): Promise<SyncKeys> {
  const master = await crypto.subtle.importKey('raw', fromBase32(secret), 'HKDF', false, [
    'deriveBits',
    'deriveKey'
  ]);
  const params = (info: string) => ({
    name: 'HKDF',
    hash: 'SHA-256',
    salt: enc.encode('kopilka-sync-v1'),
    info: enc.encode(info)
  });
  const space = hex(await crypto.subtle.deriveBits(params('space'), master, 256));
  const encKey = await crypto.subtle.deriveKey(params('enc'), master, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt'
  ]);
  const idx = await crypto.subtle.deriveKey(params('idx'), master, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, [
    'sign'
  ]);
  return { space, enc: encKey, idx };
}

/** Непрозрачный ключ объекта: сервер не узнаёт ни таблицу, ни id */
export async function objectKey(keys: SyncKeys, table: string, id: string): Promise<string> {
  const sig = await crypto.subtle.sign('HMAC', keys.idx, enc.encode(`${table}:${id}`));
  return hex(sig).slice(0, 32);
}

/** Шифрует JSON. Ключ объекта — дополнительные данные (AAD): блок нельзя подменить другим */
export async function seal(keys: SyncKeys, k: string, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(k) },
    keys.enc,
    enc.encode(JSON.stringify(value))
  );
  const out = new Uint8Array(12 + ct.byteLength);
  out.set(iv);
  out.set(new Uint8Array(ct), 12);
  return toB64(out);
}

export async function open<T>(keys: SyncKeys, k: string, blob: string): Promise<T> {
  const bytes = fromB64(blob);
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: enc.encode(k) },
    keys.enc,
    bytes.subarray(12)
  );
  return JSON.parse(dec.decode(pt)) as T;
}
