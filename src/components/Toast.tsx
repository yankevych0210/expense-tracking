import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2 } from 'lucide-react';
import { ui, useUI } from '../lib/store';
import { restoreSnapshot } from '../db/ops';

export function Toast() {
  const { toast } = useUI();

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => ui.hideToast(toast.id), toast.undo ? 5000 : 2600);
    return () => clearTimeout(t);
  }, [toast]);

  if (!toast) return null;
  return createPortal(
    <div className="toast" role="status" aria-live="polite" key={toast.id}>
      <CheckCircle2 size={18} className="toast-icon" />
      <span className="toast-text">{toast.text}</span>
      {toast.undo && (
        <button
          type="button"
          className="toast-undo"
          onClick={async () => {
            await restoreSnapshot(toast.undo!);
            ui.toast('Отменено');
          }}
        >
          Отменить
        </button>
      )}
    </div>,
    document.body
  );
}
