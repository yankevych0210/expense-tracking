import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { codeFromScan } from '../sync/link';

type Detect = (src: HTMLVideoElement, canvas: HTMLCanvasElement) => Promise<string | null>;

interface BarcodeDetectorLike {
  detect(src: CanvasImageSource): Promise<{ rawValue: string }[]>;
}
type BarcodeDetectorCtor = {
  new (opts: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats(): Promise<string[]>;
};

/** Встроенный BarcodeDetector (Chrome/Android), иначе jsQR — подгружается только при сканировании */
async function makeDetector(): Promise<Detect> {
  const BD = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (BD && (await BD.getSupportedFormats().catch((): string[] => [])).includes('qr_code')) {
    const det = new BD({ formats: ['qr_code'] });
    return async video => (await det.detect(video))[0]?.rawValue ?? null;
  }
  const jsQR = (await import('jsqr')).default;
  return async (video, canvas) => {
    const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
    const w = Math.round(video.videoWidth * scale);
    const h = Math.round(video.videoHeight * scale);
    if (!w || !h) return null;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(video, 0, 0, w, h);
    return jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' })?.data ?? null;
  };
}

/** Полноэкранный сканер QR-кода приглашения. Возвращает нормализованный код */
export function QrScanner({ onResult, onClose }: { onResult: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  const [hint, setHint] = useState('Наведите камеру на QR-код в настройках другого устройства');

  useEffect(() => {
    let stream: MediaStream | undefined;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const canvas = document.createElement('canvas');

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Камера недоступна в этом браузере. Введите код вручную.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      } catch (e) {
        const name = (e as DOMException).name;
        setError(
          name === 'NotAllowedError'
            ? 'Нет доступа к камере. Разрешите его в настройках браузера или введите код вручную.'
            : 'Не удалось включить камеру. Введите код вручную.'
        );
        return;
      }
      if (stopped) return stream.getTracks().forEach(t => t.stop());
      const v = video.current!;
      v.srcObject = stream;
      await v.play().catch(() => {});
      const detect = await makeDetector();
      const tick = async () => {
        if (stopped) return;
        try {
          const text = v.readyState >= 2 ? await detect(v, canvas) : null;
          if (text) {
            const code = codeFromScan(text);
            if (code) {
              navigator.vibrate?.(30);
              onResult(code);
              return;
            }
            setHint('Это не код Копилки. Откройте Настройки → Синхронизация → «Показать» на другом устройстве');
          }
        } catch {
          /* кадр не прочитался — пробуем следующий */
        }
        timer = setTimeout(tick, 180);
      };
      void tick();
    })();

    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach(t => t.stop());
    };
  }, [onResult]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div className="scanner" role="dialog" aria-modal="true" aria-label="Сканирование QR-кода">
      <video ref={video} className="scanner-video" playsInline muted />
      <div className="scanner-frame" aria-hidden="true" />
      <button type="button" className="scanner-close" onClick={onClose} aria-label="Закрыть сканер">
        <X size={22} />
      </button>
      <p className={`scanner-hint${error ? ' is-error' : ''}`}>{error || hint}</p>
    </div>,
    document.body
  );
}
