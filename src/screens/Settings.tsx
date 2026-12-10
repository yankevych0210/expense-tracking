import { useRef, useState } from 'react';
import { ChevronRight, Download, FileUp, Monitor, Moon, Plus, RefreshCw, Smartphone, Sun, Trash2 } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { fmt, parseAmount } from '../lib/money';
import { fmtShort } from '../lib/dates';
import { exportBackup, importBackup, recalcBaseAmounts, updateSettings, wipeAll } from '../db/ops';
import { seedDemo } from '../db/seed';
import type { Currency, Kind } from '../db/types';
import { CatBadge, Segmented, SectionTitle } from '../components/ui';
import { QuickSettings } from '../components/QuickSettings';
import { ReminderSettingsCard } from '../components/ReminderSettings';
import { SyncSettingsCard } from '../components/SyncSettings';
import { useSyncStatus } from '../sync/engine';

export function SettingsScreen() {
  const { data } = useApp();
  const [catKind, setCatKind] = useState<Kind>('expense');
  const file = useRef<HTMLInputElement>(null);
  const s = data.settings;
  const sync = useSyncStatus();
  const cats = data.categories.filter(c => c.kind === catKind && !c.archived);

  const download = async () => {
    const backup = await exportBackup();
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `kopilka-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    ui.toast('Резервная копия сохранена');
  };

  return (
    <div className="settings">
      <section className="card">
        <SectionTitle>Оформление</SectionTitle>
        <Segmented
          value={s.theme}
          onChange={theme => updateSettings({ theme })}
          ariaLabel="Тема"
          options={[
            { value: 'system', label: <><Monitor size={15} /> Авто</> },
            { value: 'light', label: <><Sun size={15} /> Светлая</> },
            { value: 'dark', label: <><Moon size={15} /> Тёмная</> }
          ]}
        />
      </section>

      <SyncSettingsCard />

      <section className="card">
        <SectionTitle>Курсы валют</SectionTitle>
        <p className="card-text">Используются для статей и счетов в валюте. Сколько гривен за 1 единицу:</p>
        <div className="rates">
          {(['USD', 'EUR', 'USDT'] as Currency[]).map(c => (
            <RateInput key={c} currency={c} value={s.rates[c]} onChange={v => updateSettings({ rates: { ...s.rates, [c]: v } })} />
          ))}
        </div>
        <button
          type="button"
          className="link-btn"
          onClick={async () => {
            await recalcBaseAmounts();
            ui.toast('Операции в валюте пересчитаны по новым курсам');
          }}
        >
          <RefreshCw size={14} /> Пересчитать прошлые валютные операции
        </button>
      </section>

      <ReminderSettingsCard />

      <QuickSettings />

      <section className="card">
        <SectionTitle
          action={
            <button type="button" className="link-btn" onClick={() => ui.open({ type: 'category', kind: catKind })}>
              <Plus size={15} /> Добавить
            </button>
          }
        >
          Категории
        </SectionTitle>
        <Segmented
          size="sm"
          value={catKind}
          onChange={setCatKind}
          options={[
            { value: 'expense', label: 'Расходы' },
            { value: 'income', label: 'Доходы' }
          ]}
        />
        <div className="list">
          {cats.map(c => (
            <button key={c.id} type="button" className="list-row" onClick={() => ui.open({ type: 'category', category: c, kind: c.kind })}>
              <CatBadge emoji={c.emoji} color={c.color} size={32} />
              <span className="list-main">
                <span>{c.name}</span>
                {c.limit ? <span className="list-sub">Лимит {fmt(c.limit)} на период</span> : null}
              </span>
              <ChevronRight size={17} className="muted" />
            </button>
          ))}
        </div>
      </section>

      <section className="card">
        <SectionTitle
          action={
            <button type="button" className="link-btn" onClick={() => ui.open({ type: 'period' })}>
              <Plus size={15} /> Новый
            </button>
          }
        >
          Периоды
        </SectionTitle>
        <div className="list">
          {[...data.periods].reverse().map(p => (
            <button key={p.id} type="button" className="list-row" onClick={() => ui.open({ type: 'period', period: p })}>
              <span className="list-main">
                <span>
                  {p.name}
                  {p.id === s.activePeriodId && <span className="acc-default">активный</span>}
                </span>
                <span className="list-sub">
                  {fmtShort(p.start)} – {fmtShort(p.end)} · {data.planItems.filter(i => i.periodId === p.id).length} статей
                </span>
              </span>
              <ChevronRight size={17} className="muted" />
            </button>
          ))}
        </div>
      </section>

      <section className="card">
        <SectionTitle>Данные</SectionTitle>
        <p className="card-text">
          {sync.enabled
            ? 'Данные хранятся на устройстве и синхронизируются в зашифрованном виде. Резервная копия всё равно не помешает — раз в месяц.'
            : 'Всё хранится только на этом устройстве. Делайте резервную копию раз в неделю или включите синхронизацию.'}
        </p>
        <div className="list">
          <button type="button" className="list-row" onClick={download}>
            <Download size={18} />
            <span className="list-main">Скачать резервную копию (.json)</span>
          </button>
          <button type="button" className="list-row" onClick={() => file.current?.click()}>
            <FileUp size={18} />
            <span className="list-main">Восстановить из копии</span>
          </button>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={async e => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                const parsed = JSON.parse(await f.text());
                ui.confirm({
                  title: 'Восстановить из копии?',
                  text: 'Текущие данные на этом устройстве будут заменены данными из файла.',
                  confirmLabel: 'Восстановить',
                  danger: true,
                  onConfirm: async () => {
                    await importBackup(parsed);
                    ui.toast('Данные восстановлены');
                  }
                });
              } catch (err) {
                ui.toast(err instanceof Error ? err.message : 'Не удалось прочитать файл');
              }
            }}
          />
          <button
            type="button"
            className="list-row"
            onClick={() =>
              ui.confirm({
                title: 'Загрузить демо-данные?',
                text: 'Все текущие данные заменятся примером с выдуманными суммами. Сначала скачайте резервную копию.',
                confirmLabel: 'Загрузить',
                danger: true,
                onConfirm: async () => {
                  await seedDemo();
                  ui.toast('Демо-данные загружены');
                }
              })
            }
          >
            <RefreshCw size={18} />
            <span className="list-main">Загрузить демо-данные</span>
          </button>
          <button
            type="button"
            className="list-row is-danger"
            onClick={() =>
              ui.confirm({
                title: 'Удалить все данные?',
                text: sync.enabled
                  ? 'Данные удалятся только с этого устройства, синхронизация на нём отключится. На других устройствах всё останется.'
                  : 'Счета, операции, планы и настройки будут удалены с этого устройства. Сначала скачайте резервную копию.',
                confirmLabel: 'Удалить всё',
                danger: true,
                onConfirm: async () => {
                  await wipeAll();
                  ui.setTab('overview');
                }
              })
            }
          >
            <Trash2 size={18} />
            <span className="list-main">Удалить все данные</span>
          </button>
        </div>
      </section>

      <section className="card">
        <SectionTitle>Установка как приложение</SectionTitle>
        <div className="install-tip">
          <Smartphone size={20} />
          <div>
            <p>
              <strong>iPhone:</strong> откройте в Safari → «Поделиться» → «На экран „Домой“».
            </p>
            <p>
              <strong>Android / компьютер:</strong> меню браузера → «Установить приложение».
            </p>
            <p className="muted">После установки Копилка открывается без адресной строки и работает без интернета.</p>
          </div>
        </div>
      </section>

      <p className="version">Копилка · версия {__APP_VERSION__}</p>
    </div>
  );
}

function RateInput({ currency, value, onChange }: { currency: Currency; value: number; onChange: (v: number) => void }) {
  const [raw, setRaw] = useState(String(value));
  return (
    <label className="rate">
      <span className="rate-cur">{currency === 'USD' ? '$ USD' : currency === 'EUR' ? '€ EUR' : '₮ USDT'}</span>
      <input
        inputMode="decimal"
        value={raw}
        onChange={e => setRaw(e.target.value)}
        onBlur={() => {
          const v = parseAmount(raw);
          if (v > 0) onChange(v);
          else setRaw(String(value));
        }}
      />
      <span className="rate-uah">₴</span>
    </label>
  );
}
