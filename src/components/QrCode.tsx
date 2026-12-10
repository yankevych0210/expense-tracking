import { useMemo } from 'react';
import { encode } from 'uqr';

/** QR-код в SVG. Всегда тёмный на белом — так его читают все камеры, и в тёмной теме тоже */
export function QrCode({ text, size = 168, label }: { text: string; size?: number; label: string }) {
  const { path, n } = useMemo(() => {
    const qr = encode(text, { ecc: 'M', border: 2 });
    let d = '';
    qr.data.forEach((row, y) =>
      row.forEach((on, x) => {
        if (on) d += `M${x} ${y}h1v1h-1z`;
      })
    );
    return { path: d, n: qr.size };
  }, [text]);
  return (
    <svg className="qr" width={size} height={size} viewBox={`0 0 ${n} ${n}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={n} height={n} style={{ fill: 'var(--qr-light)' }} />
      <path d={path} style={{ fill: 'var(--qr-dark)' }} />
    </svg>
  );
}
