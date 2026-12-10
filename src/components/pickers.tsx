import { Check } from 'lucide-react';
import { SWATCHES } from '../db/seed';
import { CATEGORY_ICONS } from '../lib/icons';

/** Выбор цвета из палитры */
export function Swatches({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="swatches" role="radiogroup" aria-label="Цвет">
      {SWATCHES.map(c => (
        <button key={c} type="button" role="radio" aria-checked={value === c} className={`swatch${value === c ? ' is-active' : ''}`} style={{ background: c }} onClick={() => onChange(c)}>
          {value === c && <Check size={14} strokeWidth={3} />}
        </button>
      ))}
    </div>
  );
}

/** Сетка иконок (категории, цели) в цвете `color` */
export function IconPicker({ value, color, onChange }: { value: string; color: string; onChange: (key: string) => void }) {
  return (
    <div className="icon-grid" style={{ '--c': color } as React.CSSProperties}>
      {Object.entries(CATEGORY_ICONS).map(([key, { icon: Icon, label }]) => (
        <button key={key} type="button" className={`icon-pick${value === key ? ' is-active' : ''}`} onClick={() => onChange(key)} aria-label={label} aria-pressed={value === key} title={label}>
          <Icon size={20} />
        </button>
      ))}
    </div>
  );
}
