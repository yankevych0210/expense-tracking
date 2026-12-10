import { useEffect, useState } from 'react';
import { AlertTriangle, CloudCheck, CloudOff, Copy, Eye, EyeOff, Link2, LockKeyhole, RefreshCw } from 'lucide-react';
import { ui } from '../lib/store';
import { createSync, disconnectSync, joinSync, syncCode, syncNow, useSyncStatus, type SyncStatus } from '../sync/engine';
import { Button, SectionTitle } from './ui';

function ago(ts: number | undefined, now: number) {
  if (!ts) return '';
  const min = Math.floor((now - ts) / 60_000);
  if (min < 1) return 'только что';
  if (min < 60) return `${min} мин назад`;
  const d = new Date(ts);
  const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  return new Date(now).toDateString() === d.toDateString() ? `в ${time}` : `${d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}, ${time}`;
}

function useNow(ms = 30_000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

function StatusLine({ st }: { st: SyncStatus }) {
  const now = useNow();
  if (st.syncing)
    return (
      <div className="sync-status">
        <RefreshCw size={18} className="spin" /> Синхронизация…
      </div>
    );
  if (st.error)
    return (
      <div className="sync-status is-error">
        <AlertTriangle size={18} /> {st.error}
      </div>
    );
  if (st.offline)
    return (
      <div className="sync-status is-muted">
        <CloudOff size={18} /> Нет сети — изменения отправятся, когда появится интернет
      </div>
    );
  return (
    <div className="sync-status is-ok">
      <CloudCheck size={18} /> Синхронизировано {ago(st.lastSyncAt, now)}
    </div>
  );
}

/** Ввод кода с другого устройства. Используется в настройках и на стартовом экране */
export function JoinSyncForm({ onDone, onCancel }: { onDone?: () => void; onCancel?: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await joinSync(code);
      ui.toast('Устройство подключено');
      onDone?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не получилось подключиться');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="sync-join"
      onSubmit={e => {
        e.preventDefault();
        void submit();
      }}
    >
      <label className="field-label" htmlFor="sync-code">
        Код с другого устройства
      </label>
      <input
        id="sync-code"
        className="input sync-code-input"
        value={code}
        onChange={e => setCode(e.target.value)}
        placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        autoFocus
      />
      <p className="field-hint">
        На том устройстве: Настройки → Синхронизация → «Показать код». Данные этого устройства заменятся общими.
      </p>
      {error && <p className="sync-error">{error}</p>}
      <div className="sync-actions">
        {onCancel && (
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            Отмена
          </Button>
        )}
        <Button type="submit" variant="primary" disabled={busy || code.trim().length < 24}>
          {busy ? <RefreshCw size={16} className="spin" /> : <Link2 size={16} />} Подключить
        </Button>
      </div>
    </form>
  );
}

export function SyncSettingsCard() {
  const st = useSyncStatus();
  const [mode, setMode] = useState<'idle' | 'join'>('idle');
  const [showCode, setShowCode] = useState(false);
  const [busy, setBusy] = useState(false);

  const enable = async () => {
    setBusy(true);
    try {
      await createSync();
      setShowCode(true);
      ui.toast('Синхронизация включена');
    } catch (e) {
      ui.toast(e instanceof Error ? e.message : 'Не удалось включить синхронизацию');
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(syncCode());
      ui.toast('Код скопирован');
    } catch {
      ui.toast('Не удалось скопировать — выделите код вручную');
    }
  };

  return (
    <section className="card" id="sync">
      <SectionTitle>Синхронизация</SectionTitle>

      {!st.enabled ? (
        mode === 'join' ? (
          <JoinSyncForm onCancel={() => setMode('idle')} onDone={() => setMode('idle')} />
        ) : (
          <>
            <p className="card-text">
              Одни и те же данные на телефоне, планшете и компьютере. Без регистрации — устройства связываются секретным кодом.
            </p>
            <div className="sync-e2e">
              <LockKeyhole size={16} />
              <span>Данные шифруются на устройстве. Сервер хранит только зашифрованные блоки и не может их прочитать.</span>
            </div>
            <div className="sync-actions">
              <Button variant="primary" onClick={enable} disabled={busy}>
                {busy ? <RefreshCw size={16} className="spin" /> : <CloudCheck size={16} />} Включить
              </Button>
              <Button variant="soft" onClick={() => setMode('join')} disabled={busy}>
                <Link2 size={16} /> У меня есть код
              </Button>
            </div>
          </>
        )
      ) : (
        <>
          <StatusLine st={st} />

          <div className="sync-code-box">
            <div className="sync-code-head">
              <span>Код для другого устройства</span>
              <button type="button" className="link-btn small" onClick={() => setShowCode(v => !v)}>
                {showCode ? <EyeOff size={14} /> : <Eye size={14} />} {showCode ? 'Скрыть' : 'Показать'}
              </button>
            </div>
            {showCode ? (
              <>
                <code className="sync-code" data-testid="sync-code">
                  {syncCode()
                    .split('-')
                    .map((g, i, a) => (
                      <span key={i}>
                        {g}
                        {i < a.length - 1 ? '-' : ''}
                      </span>
                    ))}
                </code>
                <button type="button" className="link-btn small" onClick={copy}>
                  <Copy size={14} /> Скопировать код
                </button>
                <p className="field-hint">
                  Введите его на другом устройстве: Настройки → Синхронизация → «У меня есть код». Кто знает код, видит ваши данные — не
                  отправляйте его посторонним.
                </p>
              </>
            ) : (
              <code className="sync-code is-hidden" aria-hidden="true">
                ••••-••••-••••-••••-••••-••••
              </code>
            )}
          </div>

          <div className="sync-actions">
            <Button variant="soft" onClick={() => void syncNow()} disabled={st.syncing}>
              <RefreshCw size={16} className={st.syncing ? 'spin' : ''} /> Синхронизировать
            </Button>
          </div>

          <button
            type="button"
            className="link-btn small is-danger sync-off"
            onClick={() =>
              ui.confirm({
                title: 'Отключить синхронизацию?',
                text: 'Данные останутся на этом устройстве, но перестанут обновляться. На других устройствах ничего не удалится.',
                confirmLabel: 'Отключить',
                danger: true,
                onConfirm: async () => {
                  disconnectSync();
                  setShowCode(false);
                  ui.toast('Синхронизация отключена');
                }
              })
            }
          >
            <CloudOff size={14} /> Отключить на этом устройстве
          </button>
        </>
      )}
    </section>
  );
}
