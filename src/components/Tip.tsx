import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { Lightbulb, X } from 'lucide-react';

/**
 * Подсказка при первом заходе на экран. Скрывается кнопкой «Понятно» и больше не показывается
 * на этом устройстве. Все подсказки можно вернуть: Настройки → «Показать подсказки заново».
 */
const PREFIX = 'kopilka.tip.';
const LEGACY = 'kopilka.hint.swipe.'; // подсказки о свайпах до v0.11

const listeners = new Set<() => void>();
let version = 0;
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));

const seen = (id: string) => !!localStorage.getItem(PREFIX + id);

export function resetTips() {
  for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX) || k.startsWith(LEGACY)) localStorage.removeItem(k);
  version++;
  listeners.forEach(l => l());
}

const isTouch = () => matchMedia('(pointer: coarse)').matches;

export function Tip({
  id,
  title,
  children,
  touch,
  icon
}: {
  id: string;
  title: string;
  children: ReactNode;
  /** Дополнительная строка только для сенсорных экранов (свайпы) */
  touch?: ReactNode;
  icon?: ReactNode;
}) {
  useSyncExternalStore(subscribe, () => version);
  const [, force] = useState(0);
  if (seen(id)) return null;
  const close = () => {
    localStorage.setItem(PREFIX + id, '1');
    force(n => n + 1);
  };
  return (
    <aside className="tip" aria-label={`Подсказка: ${title}`}>
      <span className="tip-icon" aria-hidden="true">
        {icon ?? <Lightbulb size={18} />}
      </span>
      <div className="tip-body">
        <strong>{title}</strong>
        <p>{children}</p>
        {touch && isTouch() && <p>{touch}</p>}
        <button type="button" className="tip-ok" onClick={close}>
          Понятно
        </button>
      </div>
      <button type="button" className="tip-close" onClick={close} aria-label="Скрыть подсказку">
        <X size={16} />
      </button>
    </aside>
  );
}
