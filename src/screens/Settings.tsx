import { useRef, useState } from 'react';
import { ChevronRight, Download, FileSpreadsheet, Lightbulb, FileUp, Monitor, Moon, Plus, RefreshCw, Smartphone, Sun, Trash2 } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { fmt } from '../lib/money';
import { fmtShort } from '../lib/dates';
import { importBackup, updateSettings, wipeAll } from '../db/ops';
import { seedDemo } from '../db/seed';
import type { Kind } from '../db/types';
import { CatBadge, Segmented, SectionTitle, Switch } from '../components/ui';
import { backupAgo, downloadBackup, setBackupReminder } from '../lib/backup';
import { QuickSettings } from '../components/QuickSettings';
import { ReminderSettingsCard } from '../components/ReminderSettings';
import { SyncSettingsCard } from '../components/SyncSettings';
import { RatesCard } from '../components/RatesCard';
import { resetTips } from '../components/Tip';
import { useSyncStatus } from '../sync/engine';

export function SettingsScreen() {
  const { data } = useApp();
  const [catKind, setCatKind] = useState<Kind>('expense');
  const file = useRef<HTMLInputElement>(null);
  const s = data.settings;
  const sync = useSyncStatus();
  const cats = data.categories.filter(c => c.kind === catKind && !c.archived);

  const download = async () => {
    if ((await downloadBackup()) !== 'cancelled') ui.toast('Резервная копия сохранена');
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

      <RatesCard />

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
              <CatBadge category={c} color={c.color} size={32} />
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
        <Switch
          checked={!s.backup?.off}
          onChange={on => setBackupReminder(on)}
          label="Напоминать о копии раз в неделю"
          hint="Если копию не скачивали 7 дней"
        />
        <div className="list">
          <button type="button" className="list-row" onClick={download}>
            <Download size={18} />
            <span className="list-main">
              <span>Скачать резервную копию (.json)</span>
              <span className="list-sub" data-testid="backup-last">
                Последняя: {backupAgo(s.backup?.lastAt)}
              </span>
            </span>
          </button>
          <button type="button" className="list-row" onClick={() => ui.open({ type: 'export' })}>
            <FileSpreadsheet size={18} />
            <span className="list-main">
              <span>Экспорт в CSV / Google Таблицы</span>
              <span className="list-sub">Операции, план, счета, цели — для Excel и Google Таблиц</span>
            </span>
          </button>
          <button
            type="button"
            className="list-row"
            onClick={() => {
              resetTips();
              ui.toast('Подсказки снова появятся на экранах');
            }}
          >
            <Lightbulb size={18} />
            <span className="list-main">Показать подсказки заново</span>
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
