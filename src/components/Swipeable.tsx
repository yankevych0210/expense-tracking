import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';

export interface SwipeAction {
  label: string;
  icon: ReactNode;
  tone: 'neutral' | 'danger' | 'brand' | 'warn';
  onAction: () => void;
}

interface Props {
  children: ReactNode;
  /** Полный свайп вправо — одно действие (оплачено / повторить) */
  right?: { label: string; icon: ReactNode; tone: 'brand' | 'pos' | 'neutral'; onAction: () => void };
  /** Свайп влево открывает кнопки действий */
  left?: SwipeAction[];
  className?: string;
}

const RIGHT_THRESHOLD = 88;
const ACTION_W = 76;

// Открытой может быть только одна строка
let closeOpen: (() => void) | null = null;

/**
 * Строка со свайпами для сенсорных экранов (pointerType touch/pen).
 * Мышь не перехватывается — на компьютере строка ведёт себя как обычная кнопка.
 */
export function Swipeable({ children, right, left = [], className = '' }: Props) {
  const content = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number; base: number; axis: 'x' | 'y' | null; id: number } | null>(null);
  const suppressClick = useRef(false);
  const [dx, setDxState] = useState(0);
  // Актуальное смещение для обработчиков: быстрый жест может прийти раньше перерисовки
  const dxRef = useRef(0);
  const setDx = (v: number) => {
    dxRef.current = v;
    setDxState(v);
  };
  const [dragging, setDragging] = useState(false);
  const [armed, setArmed] = useState(false);
  const openW = left.length * ACTION_W;

  // Стабильная ссылка: по ней сравниваем «открытую» строку между рендерами
  const close = useRef(() => {
    dxRef.current = 0;
    setDxState(0);
    if (closeOpen === close) closeOpen = null;
  }).current;

  useEffect(
    () => () => {
      if (closeOpen === close) closeOpen = null;
    },
    [close]
  );

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    start.current = { x: e.clientX, y: e.clientY, base: dxRef.current, axis: null, id: e.pointerId };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const mx = e.clientX - s.x;
    const my = e.clientY - s.y;
    if (!s.axis) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      s.axis = Math.abs(mx) > Math.abs(my) * 1.2 ? 'x' : 'y';
      if (s.axis === 'x') {
        try {
          content.current?.setPointerCapture(e.pointerId);
        } catch {
          /* синтетические события без захвата */
        }
        setDragging(true);
        if (closeOpen && closeOpen !== close) closeOpen();
      }
    }
    if (s.axis !== 'x') return;
    let next = s.base + mx;
    if (!right && next > 0) next = 0;
    if (!left.length && next < 0) next = 0;
    // Сопротивление за пределами
    if (next > RIGHT_THRESHOLD) next = RIGHT_THRESHOLD + (next - RIGHT_THRESHOLD) * 0.35;
    if (next < -openW) next = -openW + (next + openW) * 0.25;
    const nowArmed = next >= RIGHT_THRESHOLD;
    if (nowArmed !== armed) {
      setArmed(nowArmed);
      if (nowArmed) navigator.vibrate?.(8);
    }
    setDx(next);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const s = start.current;
    start.current = null;
    if (!s || s.axis !== 'x') return;
    suppressClick.current = true;
    setTimeout(() => (suppressClick.current = false), 50);
    try {
      content.current?.releasePointerCapture?.(e.pointerId);
    } catch {
      /* нет захвата */
    }
    setDragging(false);
    setArmed(false);
    const dx = dxRef.current;
    if (right && dx >= RIGHT_THRESHOLD) {
      setDx(0);
      right.onAction();
      return;
    }
    if (left.length && dx < -openW / 2) {
      setDx(-openW);
      closeOpen = close;
    } else close();
  };

  const onClickCapture = (e: React.MouseEvent) => {
    if (suppressClick.current || dxRef.current !== 0) {
      e.stopPropagation();
      e.preventDefault();
      if (dxRef.current !== 0) close();
    }
  };

  const progress = Math.min(1, Math.max(0, dx / RIGHT_THRESHOLD));

  return (
    <div className={`swipe ${className}`}>
      {right && dx > 0 && (
        <div className={`swipe-bg swipe-right tone-${right.tone}${armed ? ' is-armed' : ''}`} aria-hidden="true">
          <span className="swipe-right-inner" style={{ opacity: 0.35 + progress * 0.65, transform: `scale(${0.8 + progress * 0.2})` }}>
            {right.icon}
            <span>{right.label}</span>
          </span>
        </div>
      )}
      {left.length > 0 && dx < 0 && (
        <div className="swipe-bg swipe-left" style={{ width: Math.max(openW, -dx) }}>
          {left.map(a => (
            <button
              key={a.label}
              type="button"
              className={`swipe-action tone-${a.tone}`}
              style={{ width: `${100 / left.length}%` }}
              onClick={() => {
                close();
                a.onAction();
              }}
            >
              {a.icon}
              <span>{a.label}</span>
            </button>
          ))}
        </div>
      )}
      <div
        ref={content}
        className={`swipe-content${dragging ? ' is-dragging' : ''}`}
        style={{ transform: dx ? `translate3d(${dx}px,0,0)` : undefined }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClickCapture={onClickCapture}
      >
        {children}
      </div>
    </div>
  );
}

const HINT_KEY = 'kopilka.hint.swipe';
export function SwipeHint({ text, id }: { text: string; id: string }) {
  const k = `${HINT_KEY}.${id}`;
  const [shown, setShown] = useState(() => !localStorage.getItem(k));
  if (!shown) return null;
  return (
    <div className="swipe-hint">
      <span>{text}</span>
      <button type="button" aria-label="Скрыть подсказку" onClick={() => { localStorage.setItem(k, '1'); setShown(false); }}>
        <X size={16} />
      </button>
    </div>
  );
}
