import { useEffect, useMemo } from 'react';
import { ArrowLeftRight, ChevronDown, LayoutGrid, ListChecks, Plus, Settings as SettingsIcon, Wallet } from 'lucide-react';
import { useAppData, useUI, ui, type Tab } from './lib/store';
import { AppContext } from './lib/context';
import { pickActivePeriod, summarize } from './lib/calc';
import { fmtShort } from './lib/dates';
import { requestPersistence } from './db/db';
import { Onboarding } from './screens/Onboarding';
import { Overview } from './screens/Overview';
import { Plan } from './screens/Plan';
import { Transactions } from './screens/Transactions';
import { Accounts } from './screens/Accounts';
import { SettingsScreen } from './screens/Settings';
import { SheetHost } from './sheets/SheetHost';
import { Toast } from './components/Toast';
import { IconButton } from './components/ui';

const TABS: { id: Tab; label: string; icon: typeof LayoutGrid }[] = [
  { id: 'overview', label: 'Обзор', icon: LayoutGrid },
  { id: 'plan', label: 'План', icon: ListChecks },
  { id: 'transactions', label: 'Операции', icon: ArrowLeftRight },
  { id: 'accounts', label: 'Счета', icon: Wallet }
];

const TITLES: Record<Tab, string> = {
  overview: 'Обзор',
  plan: 'План периода',
  transactions: 'Операции',
  accounts: 'Счета',
  settings: 'Настройки'
};

function useTheme(mode: 'system' | 'light' | 'dark' | undefined) {
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = mode === 'dark' || ((mode ?? 'system') === 'system' && mq.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0c1110' : '#f3f5f4');
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [mode]);
}

export default function App() {
  const data = useAppData();
  const { tab } = useUI();
  useTheme(data?.settings.theme);

  useEffect(() => {
    requestPersistence();
  }, []);

  const ctx = useMemo(() => {
    if (!data) return null;
    const period = pickActivePeriod(data.periods, data.settings.activePeriodId);
    return { data, period, summary: period ? summarize(period, data) : undefined };
  }, [data]);

  if (data === undefined) return <div className="boot" />;
  if (data === null || !ctx) return <Onboarding />;

  const { period } = ctx;
  const openAdd = () => {
    if (tab === 'plan') ui.open({ type: 'plan' });
    else ui.open({ type: 'tx' });
  };

  return (
    <AppContext.Provider value={ctx}>
      <div className="shell">
        <aside className="sidebar">
          <div className="logo">
            <span className="logo-mark" aria-hidden="true">₴</span>
            <span className="logo-name">Копилка</span>
          </div>
          <button type="button" className="btn btn-primary btn-lg btn-block sidebar-add" onClick={openAdd}>
            <Plus size={18} strokeWidth={2.6} /> {tab === 'plan' ? 'Статья плана' : 'Операция'}
          </button>
          <nav className="side-nav">
            {[...TABS, { id: 'settings' as Tab, label: 'Настройки', icon: SettingsIcon }].map(t => (
              <button key={t.id} type="button" className={`side-link${tab === t.id ? ' is-active' : ''}`} onClick={() => ui.setTab(t.id)}>
                <t.icon size={19} />
                {t.label}
              </button>
            ))}
          </nav>
          <div className="sidebar-foot">Данные хранятся на этом устройстве и работают без интернета</div>
        </aside>

        <div className="main">
          <header className="topbar">
            <div className="topbar-inner">
              <div className="topbar-left">
                <h1 className="page-title">{TITLES[tab]}</h1>
                {period && tab !== 'settings' && tab !== 'accounts' && (
                  <button type="button" className="period-btn" onClick={() => ui.open({ type: 'periods' })}>
                    <span>{period.name}</span>
                    <span className="period-dates">
                      {fmtShort(period.start)} – {fmtShort(period.end)}
                    </span>
                    <ChevronDown size={15} />
                  </button>
                )}
              </div>
              <IconButton label="Настройки" className="topbar-settings" onClick={() => ui.setTab('settings')}>
                <SettingsIcon size={21} />
              </IconButton>
            </div>
          </header>

          <main className="content" key={tab}>
            {tab === 'overview' && <Overview />}
            {tab === 'plan' && <Plan />}
            {tab === 'transactions' && <Transactions />}
            {tab === 'accounts' && <Accounts />}
            {tab === 'settings' && <SettingsScreen />}
          </main>
        </div>

        <nav className="tabbar" aria-label="Разделы">
          {TABS.slice(0, 2).map(t => (
            <TabButton key={t.id} t={t} active={tab === t.id} />
          ))}
          <button type="button" className="tab-fab" aria-label="Добавить" onClick={openAdd}>
            <Plus size={26} strokeWidth={2.6} />
          </button>
          {TABS.slice(2).map(t => (
            <TabButton key={t.id} t={t} active={tab === t.id} />
          ))}
        </nav>
      </div>
      <SheetHost />
      <Toast />
    </AppContext.Provider>
  );
}

function TabButton({ t, active }: { t: (typeof TABS)[number]; active: boolean }) {
  return (
    <button type="button" className={`tab${active ? ' is-active' : ''}`} onClick={() => ui.setTab(t.id)} aria-current={active ? 'page' : undefined}>
      <t.icon size={22} strokeWidth={active ? 2.3 : 1.9} />
      <span>{t.label}</span>
    </button>
  );
}
