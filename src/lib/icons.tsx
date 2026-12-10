/**
 * Иконки категорий — линейные иконки lucide вместо эмодзи (единый стиль, не зависит от шрифта системы).
 * В данных хранится ключ (`category.icon`). Старые категории с эмодзи (до v0.11, резервные копии,
 * другие устройства) сопоставляются по таблице EMOJI_TO_ICON — миграция базы не нужна.
 */
import {
  ArrowLeftRight,
  Baby,
  Banknote,
  Bitcoin,
  BookOpen,
  Briefcase,
  Bus,
  CarFront,
  CarTaxiFront,
  Cat,
  Clapperboard,
  Coffee,
  Coins,
  CreditCard,
  Dog,
  Dumbbell,
  Fuel,
  Gamepad2,
  Gift,
  GraduationCap,
  HandCoins,
  Heart,
  House,
  Landmark,
  Laptop,
  Lightbulb,
  Music,
  Package,
  PartyPopper,
  PawPrint,
  PiggyBank,
  Pill,
  Pizza,
  Plane,
  Plus,
  Receipt,
  Repeat,
  Scissors,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Sofa,
  Sparkles,
  Stethoscope,
  Tag,
  TrainFront,
  TreePalm,
  TrendingUp,
  Undo2,
  UtensilsCrossed,
  Wifi,
  Wrench,
  type LucideIcon
} from 'lucide-react';
import type { Category } from '../db/types';

/** Порядок = порядок в выборе иконки */
export const CATEGORY_ICONS: Record<string, { icon: LucideIcon; label: string }> = {
  groceries: { icon: ShoppingCart, label: 'Продукты' },
  cafe: { icon: Coffee, label: 'Кафе' },
  restaurant: { icon: UtensilsCrossed, label: 'Ресторан' },
  pizza: { icon: Pizza, label: 'Еда на вынос' },
  shopping: { icon: ShoppingBag, label: 'Покупки' },
  home: { icon: House, label: 'Дом' },
  furniture: { icon: Sofa, label: 'Интерьер' },
  utilities: { icon: Lightbulb, label: 'Коммуналка' },
  phone: { icon: Smartphone, label: 'Телефон' },
  internet: { icon: Wifi, label: 'Интернет' },
  subscriptions: { icon: Repeat, label: 'Подписки' },
  bills: { icon: Receipt, label: 'Счета' },
  card: { icon: CreditCard, label: 'Кредит, карта' },
  bank: { icon: Landmark, label: 'Банк' },
  health: { icon: Stethoscope, label: 'Здоровье' },
  pharmacy: { icon: Pill, label: 'Аптека' },
  sport: { icon: Dumbbell, label: 'Спорт' },
  beauty: { icon: Sparkles, label: 'Красота' },
  haircut: { icon: Scissors, label: 'Стрижка' },
  clothes: { icon: Shirt, label: 'Одежда' },
  pet: { icon: PawPrint, label: 'Питомец' },
  dog: { icon: Dog, label: 'Собака' },
  cat: { icon: Cat, label: 'Кошка' },
  kids: { icon: Baby, label: 'Дети' },
  car: { icon: CarFront, label: 'Авто' },
  fuel: { icon: Fuel, label: 'Топливо' },
  taxi: { icon: CarTaxiFront, label: 'Такси' },
  bus: { icon: Bus, label: 'Транспорт' },
  train: { icon: TrainFront, label: 'Поезд' },
  travel: { icon: Plane, label: 'Путешествия' },
  vacation: { icon: TreePalm, label: 'Отпуск' },
  gift: { icon: Gift, label: 'Подарки' },
  holiday: { icon: PartyPopper, label: 'Праздники' },
  movies: { icon: Clapperboard, label: 'Кино' },
  games: { icon: Gamepad2, label: 'Игры' },
  music: { icon: Music, label: 'Музыка' },
  education: { icon: GraduationCap, label: 'Учёба' },
  books: { icon: BookOpen, label: 'Книги' },
  tools: { icon: Wrench, label: 'Ремонт' },
  heart: { icon: Heart, label: 'Благотворительность' },
  salary: { icon: Briefcase, label: 'Зарплата' },
  freelance: { icon: Laptop, label: 'Подработка' },
  cash: { icon: Banknote, label: 'Наличные' },
  savings: { icon: PiggyBank, label: 'Накопления' },
  invest: { icon: TrendingUp, label: 'Инвестиции' },
  crypto: { icon: Bitcoin, label: 'Крипто' },
  coins: { icon: Coins, label: 'Монеты' },
  debt: { icon: HandCoins, label: 'Долги' },
  refund: { icon: Undo2, label: 'Возвраты' },
  other: { icon: Package, label: 'Другое' },
  plus: { icon: Plus, label: 'Прочее' },
  tag: { icon: Tag, label: 'Метка' }
};

/** Служебные иконки — не показываются в выборе */
const SERVICE_ICONS: Record<string, LucideIcon> = { transfer: ArrowLeftRight };

const EMOJI_TO_ICON: Record<string, string> = {
  '🛒': 'groceries', '🍔': 'restaurant', '☕': 'cafe', '🍕': 'pizza', '🏠': 'home', '💡': 'utilities',
  '📱': 'phone', '🌐': 'internet', '💳': 'card', '🏦': 'bank', '🩺': 'health', '💊': 'pharmacy',
  '🐶': 'dog', '🐱': 'cat', '🚗': 'car', '⛽': 'fuel', '🚕': 'taxi', '🚌': 'bus', '💅': 'beauty',
  '💇': 'haircut', '👕': 'clothes', '🛋': 'furniture', '🎁': 'gift', '🎄': 'holiday', '✈': 'travel',
  '🏖': 'vacation', '🎓': 'education', '📚': 'books', '🎮': 'games', '🎬': 'movies', '🏋': 'sport',
  '👶': 'kids', '💼': 'salary', '🧑‍💻': 'freelance', '🪙': 'crypto', '↩': 'refund', '💰': 'savings',
  '📦': 'other', '🔧': 'tools', '❤': 'heart', '➕': 'plus'
};

/** Ключ иконки категории (новое поле icon или сопоставление старого эмодзи) */
export function categoryIconKey(c?: Pick<Category, 'icon' | 'emoji' | 'kind'>): string {
  if (!c) return 'tag';
  if (c.icon && CATEGORY_ICONS[c.icon]) return c.icon;
  const e = c.emoji?.replace(/️/g, '');
  return (e && EMOJI_TO_ICON[e]) || (c.kind === 'income' ? 'coins' : 'tag');
}

export function CategoryIcon({ category, iconKey, size = 16, className }: { category?: Pick<Category, 'icon' | 'emoji' | 'kind'>; iconKey?: string; size?: number; className?: string }) {
  const key = iconKey ?? categoryIconKey(category);
  const Icon = CATEGORY_ICONS[key]?.icon ?? SERVICE_ICONS[key] ?? Tag;
  return <Icon size={size} className={className} aria-hidden="true" />;
}
