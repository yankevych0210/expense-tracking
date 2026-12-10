/**
 * Модель данных. Все суммы хранятся в валюте записи; для сводок
 * переводятся в базовую валюту (UAH) по курсам из настроек.
 * Подробно — docs/ARCHITECTURE.md.
 */

export type Currency = 'UAH' | 'USD' | 'EUR' | 'USDT';
export const CURRENCIES: Currency[] = ['UAH', 'USD', 'EUR', 'USDT'];

export type Kind = 'income' | 'expense';
export type TxKind = Kind | 'transfer';
export type ThemeMode = 'system' | 'light' | 'dark';

/** ISO-дата без времени: YYYY-MM-DD */
export type ISODate = string;

export interface Settings {
  id: 'main';
  baseCurrency: 'UAH';
  /** Курс 1 единицы валюты к гривне */
  rates: Record<Currency, number>;
  /** Откуда взяты курсы (сбрасывается при ручной правке) */
  ratesSource?: RatesSource;
  /** @deprecated v0.6 — дата курса НБУ; читается как ratesSource { provider: 'nbu' } */
  ratesNbuDate?: ISODate;
  theme: ThemeMode;
  activePeriodId?: string;
  defaultAccountId?: string;
  onboarded: boolean;
  /** Закреплённые быстрые траты (одно касание) */
  quickTemplates?: QuickTemplate[];
  /**
   * Первый запуск «с чистого листа»: пока поле есть, на «Обзоре» карточка «Уточните балансы».
   * done — счета, баланс которых уже уточнён или подтверждён.
   */
  balanceSetup?: { done: string[] };
  /** Резервная копия: когда делали и когда напомнить (раз в неделю) */
  backup?: BackupState;
  /** Напоминания о сроках */
  reminders?: ReminderSettings;
  /** Схема данных — для будущих миграций импорта */
  schemaVersion: number;
}

export type RateProvider = 'nbu' | 'mono';
/** Какой курс банка брать: покупка (банк покупает валюту), продажа или средний */
export type MonoSide = 'buy' | 'sell' | 'mid';
export interface RatesSource {
  provider: RateProvider;
  date: ISODate;
  side?: MonoSide;
}

export interface BackupState {
  /** Когда последний раз скачивали копию (мс) */
  lastAt?: number;
  /** Не напоминать раньше этого момента (мс) */
  remindAfter: number;
  /** Напоминание выключено */
  off?: boolean;
}

export interface ReminderSettings {
  /** Системное уведомление при открытии приложения (раз в день) */
  notify: boolean;
  /** За сколько дней напоминать (0 — в день платежа) */
  daysBefore: number;
  /** Время будильника в календаре, HH:MM */
  time: string;
  /** Число платежей на иконке приложения */
  badge: boolean;
}

/** Шаблон быстрой операции */
export interface QuickTemplate {
  id: string;
  kind: Kind;
  title: string;
  amount: number;
  categoryId?: string;
  accountId?: string;
}

export type AccountKind = 'card' | 'cash' | 'crypto' | 'savings' | 'other';

export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  currency: Currency;
  color: string;
  /** Баланс на момент добавления счёта в приложение */
  initialBalance: number;
  archived: boolean;
  order: number;
  createdAt: number;
}

export interface Category {
  id: string;
  name: string;
  kind: Kind;
  /** Ключ иконки из lib/icons.tsx (с v0.11) */
  icon?: string;
  /** Эмодзи — у категорий до v0.11; показывается через сопоставление с иконкой */
  emoji?: string;
  color: string;
  /** Лимит на период (UAH) — для «конвертных» трат вроде еды */
  limit?: number;
  archived: boolean;
  order: number;
}

/** Бюджетный период: месяц или любой диапазон («декабрь → 5 января») */
export interface Period {
  id: string;
  name: string;
  start: ISODate;
  end: ISODate;
  createdAt: number;
}

export type PlanStatus = 'planned' | 'partial' | 'done' | 'skipped';

/** Статья плана — то, что раньше было пунктом чек-листа */
export interface PlanItem {
  id: string;
  periodId: string;
  kind: Kind;
  title: string;
  /** Плановая сумма в валюте `currency` (до налога) */
  amount: number;
  currency: Currency;
  /** Налог в % — для доходов в валюте (ФЛП и т.п.) */
  taxPercent?: number;
  categoryId?: string;
  accountId?: string;
  dueDate?: ISODate;
  note?: string;
  /** Переносить в следующий период */
  recurring: boolean;
  installmentId?: string;
  status: PlanStatus;
  order: number;
  createdAt: number;
}

export interface Transaction {
  id: string;
  date: ISODate;
  kind: TxKind;
  /** Сумма в валюте счёта */
  amount: number;
  currency: Currency;
  /** Сумма в гривне по курсу на момент записи — для истории */
  baseAmount: number;
  accountId: string;
  /** Для переводов */
  toAccountId?: string;
  toAmount?: number;
  categoryId?: string;
  planItemId?: string;
  note?: string;
  createdAt: number;
}

/** Оплата частями / кредит */
export interface Installment {
  id: string;
  title: string;
  accountId?: string;
  categoryId?: string;
  payment: number;
  paymentsTotal: number;
  paymentsDone: number;
  dayOfMonth: number;
  active: boolean;
  note?: string;
  createdAt: number;
}

/**
 * Цель накопления. Прогресс — либо баланс привязанного счёта (`accountId`),
 * либо счётчик `saved`, который пополняют вручную.
 */
export interface Goal {
  id: string;
  name: string;
  /** Ключ иконки из lib/icons.tsx */
  icon: string;
  color: string;
  /** Сколько нужно накопить, в валюте `currency` */
  target: number;
  currency: Currency;
  /** К какой дате (необязательно) — из неё считается «в месяц» */
  deadline?: ISODate;
  /** Счёт, баланс которого и есть прогресс цели */
  accountId?: string;
  /** Отложено вручную (когда счёт не привязан), в валюте цели */
  saved: number;
  order: number;
  createdAt: number;
}

export interface BackupFile {
  app: 'kopilka';
  schemaVersion: number;
  exportedAt: string;
  settings: Settings;
  accounts: Account[];
  categories: Category[];
  periods: Period[];
  planItems: PlanItem[];
  transactions: Transaction[];
  installments: Installment[];
  /** С v0.12 (schemaVersion 2) */
  goals?: Goal[];
}
