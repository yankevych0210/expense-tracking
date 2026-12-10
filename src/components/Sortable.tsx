import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { GripVertical } from 'lucide-react';

/**
 * Список, который можно упорядочить перетаскиванием за ручку.
 * Мышь, палец и стилус (pointer events), клавиатура — стрелки вверх/вниз на ручке.
 * Свайпы строк не мешают: ручка не отдаёт событие наверх и запрещает прокрутку жестом (touch-action: none).
 */

interface Drag {
  id: string;
  from: number;
  pointerId: number;
  startY: number; // clientY + scrollY в момент захвата
  lastClientY: number;
  tops: number[]; // середины строк в координатах документа
  slot: number; // высота строки + промежуток
}

export function SortableList<T>({
  items,
  getId,
  onReorder,
  render,
  className = ''
}: {
  items: T[];
  getId: (item: T) => string;
  /** Новый порядок видимых id и id перемещённого */
  onReorder: (ids: string[], movedId: string) => void;
  render: (item: T, handle: ReactNode) => ReactNode;
  className?: string;
}) {
  const ids = items.map(getId);
  const key = ids.join('|');
  // Порядок после броска держим локально, пока база не вернёт его же — иначе строка мигнёт назад
  const [local, setLocal] = useState<string[] | null>(null);
  useEffect(() => setLocal(null), [key]);
  const order = local && local.length === ids.length && local.every(id => ids.includes(id)) ? local : ids;
  const byId = new Map(items.map(i => [getId(i), i]));

  const list = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [view, setView] = useState<{ id: string; dy: number; to: number } | null>(null);
  const raf = useRef(0);

  const targetIndex = (d: Drag, dy: number) => {
    const center = d.tops[d.from] + dy;
    let to = 0;
    d.tops.forEach((c, i) => {
      if (i !== d.from && c < center) to++;
    });
    return to;
  };

  const update = () => {
    const d = drag.current;
    if (!d) return;
    const dy = d.lastClientY + window.scrollY - d.startY;
    setView({ id: d.id, dy, to: targetIndex(d, dy) });
  };

  // Автопрокрутка у краёв экрана
  const autoScroll = () => {
    const d = drag.current;
    if (!d) return;
    const edge = 90;
    const bottomEdge = window.innerHeight - 110; // таб-бар снизу
    const speed = d.lastClientY < edge ? -(edge - d.lastClientY) / 6 : d.lastClientY > bottomEdge ? (d.lastClientY - bottomEdge) / 6 : 0;
    if (speed) {
      window.scrollBy(0, speed);
      update();
    }
    raf.current = requestAnimationFrame(autoScroll);
  };

  const start = (id: string, e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const rows = [...(list.current?.querySelectorAll<HTMLElement>(':scope > [data-sort-id]') ?? [])];
    const rects = rows.map(r => r.getBoundingClientRect());
    const from = order.indexOf(id);
    if (from < 0 || !rects.length) return;
    // Соседи сдвигаются на высоту перетаскиваемой строки + промежуток между строками
    const gap = rects.length > 1 ? Math.max(0, rects[1].top - rects[0].bottom) : 0;
    const slot = rects[from].height + gap;
    drag.current = {
      id,
      from,
      pointerId: e.pointerId,
      startY: e.clientY + window.scrollY,
      lastClientY: e.clientY,
      tops: rects.map(r => r.top + window.scrollY + r.height / 2),
      slot
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* старые браузеры */
    }
    navigator.vibrate?.(12);
    setView({ id, dy: 0, to: from });
    raf.current = requestAnimationFrame(autoScroll);
  };

  const move = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    e.preventDefault();
    d.lastClientY = e.clientY;
    update();
  };

  const finish = (e: PointerEvent<HTMLButtonElement>, cancel = false) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    cancelAnimationFrame(raf.current);
    drag.current = null;
    const to = targetIndex(d, d.lastClientY + window.scrollY - d.startY);
    setView(null);
    if (cancel || to === d.from) return;
    const next = [...order];
    next.splice(d.from, 1);
    next.splice(to, 0, d.id);
    setLocal(next);
    onReorder(next, d.id);
  };

  const onKey = (id: string, e: KeyboardEvent<HTMLButtonElement>) => {
    e.stopPropagation(); // Enter на ручке не должен открывать статью
    const dir = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!dir) return;
    e.preventDefault();
    const from = order.indexOf(id);
    const to = from + dir;
    if (to < 0 || to >= order.length) return;
    const next = [...order];
    next.splice(from, 1);
    next.splice(to, 0, id);
    setLocal(next);
    onReorder(next, id);
  };

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const shiftOf = (i: number) => {
    if (!view || !drag.current) return 0;
    const { from, slot } = drag.current;
    if (order[i] === view.id) return view.dy;
    if (from < view.to && i > from && i <= view.to) return -slot;
    if (view.to < from && i >= view.to && i < from) return slot;
    return 0;
  };

  return (
    <div ref={list} className={`sortable${view ? ' is-sorting' : ''} ${className}`}>
      {order.map((id, i) => {
        const item = byId.get(id);
        if (!item) return null;
        const dragging = view?.id === id;
        const dy = shiftOf(i);
        const handle = (
          <button
            type="button"
            className="drag-handle"
            aria-label="Перетащить, стрелки ↑↓ — переместить"
            title="Перетащите, чтобы изменить порядок"
            onPointerDown={e => start(id, e)}
            onPointerMove={move}
            onPointerUp={e => finish(e)}
            onPointerCancel={e => finish(e, true)}
            onClick={e => e.stopPropagation()}
            onKeyDown={e => onKey(id, e)}
          >
            <GripVertical size={18} />
          </button>
        );
        return (
          <div
            key={id}
            data-sort-id={id}
            className={`sort-item${dragging ? ' is-dragging' : ''}`}
            style={dy ? { transform: `translateY(${dy}px)` } : undefined}
          >
            {render(item, handle)}
          </div>
        );
      })}
    </div>
  );
}
