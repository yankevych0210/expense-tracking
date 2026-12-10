import { useRef, useState } from 'react';
import { CalendarCheck2, FileUp, Sparkles, WifiOff } from 'lucide-react';
import { seedDemo, seedEmpty } from '../db/seed';
import { importBackup } from '../db/ops';
import { Button } from '../components/ui';

export function Onboarding() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не получилось');
      setBusy(false);
    }
  };

  return (
    <div className="onboarding">
      <div className="onb-card">
        <div className="onb-logo" aria-hidden="true">₴</div>
        <h1>Копилка</h1>
        <p className="onb-lead">Планируйте период, отмечайте оплаты и всегда знайте, сколько денег по-настоящему свободно.</p>

        <ul className="onb-points">
          <li>
            <CalendarCheck2 size={18} /> План доходов и расходов на месяц или любой период
          </li>
          <li>
            <Sparkles size={18} /> «Свободно до конца периода» и лимит на день
          </li>
          <li>
            <WifiOff size={18} /> Всё хранится на устройстве и работает офлайн
          </li>
        </ul>

        <div className="onb-actions">
          <Button variant="primary" size="lg" block disabled={busy} onClick={() => run(seedEmpty)}>
            Начать с чистого листа
          </Button>
          <Button size="lg" block disabled={busy} onClick={() => run(seedDemo)}>
            Посмотреть на примере
          </Button>
          <Button variant="ghost" block disabled={busy} onClick={() => file.current?.click()}>
            <FileUp size={17} /> Восстановить из резервной копии
          </Button>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={e => {
              const f = e.target.files?.[0];
              if (f) run(async () => importBackup(JSON.parse(await f.text())));
            }}
          />
        </div>
        {error && <p className="onb-error">{error}</p>}
      </div>
    </div>
  );
}
