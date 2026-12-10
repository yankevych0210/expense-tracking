/**
 * Ссылка-приглашение для подключения устройства: `https://…/#join=КОД`.
 * Код в части после `#` — браузер не отправляет её на сервер, в логи хостинга он не попадает.
 *
 * Модуль импортируется первым в main.tsx: забирает код из адреса и убирает его
 * (адрес не остаётся в истории с кодом), до того как store прочитает вкладку из hash.
 */
import { isNative, PUBLIC_URL } from '../lib/native';
import { normalizeCode } from './crypto';

let pending: string | null = null;

if (typeof location !== 'undefined') {
  const m = location.hash.match(/^#join=([A-Za-z0-9-]+)/);
  if (m) {
    pending = normalizeCode(m[1]);
    history.replaceState(null, '', location.pathname + location.search + '#settings');
  }
}

/** Код из открытой ссылки-приглашения (если была), без удаления */
export const pendingJoinCode = () => pending;
export const clearPendingJoin = () => {
  pending = null;
};

export function joinLink(secret: string): string {
  return `${isNative ? PUBLIC_URL : location.origin}/#join=${secret}`;
}

/** Код из отсканированного текста: ссылка-приглашение или сам код */
export function codeFromScan(text: string): string | null {
  const m = text.match(/#join=([A-Za-z0-9-]+)/);
  return normalizeCode(m ? m[1] : text);
}
