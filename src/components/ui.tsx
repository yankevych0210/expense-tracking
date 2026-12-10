import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import type { Currency } from '../db/types';
import { fmt } from '../lib/money';
import { CategoryIcon } from '../lib/icons';
import type { Category } from '../db/types';

/* ───────────── Кнопки ───────────── */

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft';
export function Button({
  variant = 'secondary',
  size = 'md',
  block,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md' | 'lg'; block?: boolean }) {
  return <button type="button" className={`btn btn-${variant} btn-${size}${block ? ' btn-block' : ''} ${className}`} {...rest} />;
}

export function IconButton({ label, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" aria-label={label} title={label} className={`icon-btn ${className}`} {...rest} />;
}

/* ───────────── Деньги ───────────── */

export function Money({
  value,
  currency = 'UAH',
  sign,
  tone,
  className = ''
}: {
  value: number;
  currency?: Currency;
  sign?: boolean;
  tone?: 'pos' | 'neg' | 'auto' | 'muted';
  className?: string;
}) {
  const t = tone === 'auto' ? (value > 0.004 ? 'pos' : value < -0.004 ? 'neg' : undefined) : tone;
  return <span className={`money${t ? ' tone-' + t : ''} ${className}`}>{fmt(value, currency, { sign })}</span>;
}

/* ───────────── Прогресс ───────────── */

export function Progress({ value, tone = 'brand', thin, color }: { value: number; tone?: 'brand' | 'warn' | 'neg' | 'pos' | 'inv'; thin?: boolean; color?: string }) {
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className={`progress${thin ? ' thin' : ''} progress-${tone}`} role="progressbar" aria-valuenow={Math.round(v * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className="progress-fill" style={{ width: `${v * 100}%`, ...(color ? { background: color } : null) }} />
    </div>
  );
}

/* ───────────── Чекбокс ───────────── */

export function CheckCircle({
  checked,
  partial,
  onToggle,
  label,
  kind
}: {
  checked: boolean;
  partial?: number;
  onToggle: () => void;
  label: string;
  kind?: 'income' | 'expense';
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      className={`check${checked ? ' is-on' : ''}${kind === 'income' ? ' is-income' : ''}`}
      onClick={e => {
        e.stopPropagation();
        onToggle();
      }}
      style={partial && !checked ? ({ '--p': `${Math.round(partial * 360)}deg` } as React.CSSProperties) : undefined}
      data-partial={partial && !checked ? 'true' : undefined}
    >
      <Check size={15} strokeWidth={3} />
    </button>
  );
}

/* ───────────── Сегменты ───────────── */

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = 'md',
  ariaLabel
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  size?: 'sm' | 'md';
  ariaLabel?: string;
}) {
  return (
    <div className={`segmented seg-${size}`} role="tablist" aria-label={ariaLabel}>
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          className={o.value === value ? 'is-active' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Chip({ active, onClick, children, color }: { active?: boolean; onClick?: () => void; children: ReactNode; color?: string }) {
  return (
    <button type="button" className={`chip${active ? ' is-active' : ''}`} onClick={onClick} style={color ? ({ '--chip': color } as React.CSSProperties) : undefined}>
      {children}
    </button>
  );
}

/* ───────────── Формы ───────────── */

/** group — для набора кнопок (чипы, сетка категорий): <div role="group"> вместо <label> */
export function Field({ label, hint, children, className = '', group }: { label: string; hint?: ReactNode; children: ReactNode; className?: string; group?: boolean }) {
  if (group) {
    return (
      <div className={`field ${className}`} role="group" aria-label={label}>
        <span className="field-label">{label}</span>
        {children}
        {hint && <span className="field-hint">{hint}</span>}
      </div>
    );
  }
  return (
    <label className={`field ${className}`}>
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Switch({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="switch-row">
      <span>
        <span className="switch-label">{label}</span>
        {hint && <span className="switch-hint">{hint}</span>}
      </span>
      <input type="checkbox" className="switch" checked={checked} onChange={e => onChange(e.target.checked)} />
    </label>
  );
}

/* ───────────── Шторка ───────────── */

export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'md'
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [closing, setClosing] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  const close = () => {
    setClosing(true);
    setTimeout(() => {
      setClosing(false);
      onClose();
    }, 160);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    document.documentElement.classList.add('no-scroll');
    const first = panel.current?.querySelector<HTMLElement>('[data-autofocus]');
    if (first && window.matchMedia('(pointer: fine)').matches) setTimeout(() => first.focus(), 60);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.documentElement.classList.remove('no-scroll');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div className={`sheet-root${closing ? ' is-closing' : ''}`}>
      <div className="sheet-backdrop" onClick={close} />
      <div ref={panel} className={`sheet sheet-${size}`} role="dialog" aria-modal="true">
        <div className="sheet-grip" aria-hidden="true" />
        <header className="sheet-head">
          <h2 className="sheet-title">{title}</h2>
          <IconButton label="Закрыть" onClick={close}>
            <X size={20} />
          </IconButton>
        </header>
        <div className="sheet-body">{children}</div>
        {footer && <footer className="sheet-foot">{footer}</footer>}
      </div>
    </div>,
    document.body
  );
}

/* ───────────── Прочее ───────────── */

export function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <div className="empty-title">{title}</div>
      {text && <div className="empty-text">{text}</div>}
      {action}
    </div>
  );
}

export function CatBadge({
  category,
  iconKey,
  color,
  size = 36
}: {
  category?: Pick<Category, 'icon' | 'emoji' | 'kind'>;
  iconKey?: string;
  color?: string;
  size?: number;
}) {
  return (
    <span className="cat-badge" style={{ '--c': color ?? 'var(--text-3)', width: size, height: size } as React.CSSProperties} aria-hidden="true">
      <CategoryIcon category={category} iconKey={iconKey} size={Math.round(size * 0.5)} />
    </span>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="section-title">
      <h3>{children}</h3>
      {action}
    </div>
  );
}
