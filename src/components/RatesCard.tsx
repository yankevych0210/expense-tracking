import { useState } from 'react';
import { ArrowRight, Landmark, RefreshCw } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { parseAmount } from '../lib/money';
import { fmtLong } from '../lib/dates';
import { fetchNbuRates, type NbuRates } from '../lib/nbu';
import { recalcBaseAmounts, updateSettings } from '../db/ops';
import type { Currency } from '../db/types';
import { Button, SectionTitle } from './ui';

const SHOWN: Exclude<Currency, 'UAH'>[] = ['USD', 'EUR', 'USDT'];
const LABEL: Record<(typeof SHOWN)[number], string> = { USD: '$ USD', EUR: '€ EUR', USDT: '₮ USDT' };
const num = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 2 });

export function RatesCard() {
  const { data } = useApp();
  const s = data.settings;
  const [busy, setBusy] = useState(false);
  const [nbu, setNbu] = useState<NbuRates | null>(null);

  const load = async () => {
    setBusy(true);
    try {
      setNbu(await fetchNbuRates());
    } catch (e) {
      ui.toast(e instanceof Error ? e.message : 'Не удалось получить курс НБУ');
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!nbu) return;
    await updateSettings({ rates: { ...s.rates, ...nbu.rates }, ratesNbuDate: nbu.date });
    setNbu(null);
    ui.toast(`Курсы обновлены по НБУ на ${fmtLong(nbu.date, false)}`);
  };

  const same = nbu && SHOWN.every(c => nbu.rates[c] === s.rates[c]);

  return (
    <section className="card" id="rates">
      <SectionTitle
        action={
          !nbu && (
            <button type="button" className="link-btn" onClick={load} disabled={busy}>
              {busy ? <RefreshCw size={15} className="spin" /> : <Landmark size={15} />} Курс НБУ
            </button>
          )
        }
      >
        Курсы валют
      </SectionTitle>
      <p className="card-text">
Используются для статей и счетов в валюте. Сколько гривен за 1 единицу:</p>

      {nbu ? (
        <div className="nbu-preview" role="group" aria-label="Курс НБУ">
          <div className="nbu-head">
            <Landmark size={16} /> Курс НБУ на {fmtLong(nbu.date)}
          </div>
          <div className="nbu-rows">
            {SHOWN.map(c => {
              const changed = nbu.rates[c] !== s.rates[c];
              return (
                <div key={c} className="nbu-row">
                  <span className="nbu-cur">{LABEL[c]}</span>
                  <span className={`nbu-old${changed ? ' is-changed' : ''}`}>{num(s.rates[c])}</span>
                  <ArrowRight size={14} className="nbu-arrow" />
                  <span className={`nbu-new${changed ? ' is-changed' : ''}`}>{num(nbu.rates[c])} ₴</span>
                  {c === 'USDT' && <span className="nbu-note">как доллар</span>}
                </div>
              );
            })}
          </div>
          {same && <p className="field-hint">Курсы уже совпадают с НБУ.</p>}
          <div className="sync-actions">
            <Button variant="ghost" onClick={() => setNbu(null)}>
              Отмена
            </Button>
            <Button variant="primary" onClick={apply} disabled={!!same}>
              Применить
            </Button>
          </div>
        </div>
      ) : (
        <div className="rates">
          {SHOWN.map(c => (
            // key с курсом — поле обновится, когда курс поменяется извне (НБУ, синхронизация)
            <RateInput
              key={`${c}:${s.rates[c]}`}
              currency={c}
              value={s.rates[c]}
              onChange={v => updateSettings({ rates: { ...s.rates, [c]: v }, ratesNbuDate: undefined })}
            />
          ))}
        </div>
      )}
      {!nbu && s.ratesNbuDate && (
        <p className="rates-src">
          <Landmark size={13} /> Официальный курс НБУ на {fmtLong(s.ratesNbuDate, false)}
        </p>
      )}

      <button
        type="button"
        className="link-btn"
        onClick={async () => {
          await recalcBaseAmounts();
          ui.toast('Операции в валюте пересчитаны по новым курсам');
        }}
      >
        <RefreshCw size={14} /> Пересчитать прошлые валютные операции
      </button>
    </section>
  );
}

function RateInput({ currency, value, onChange }: { currency: (typeof SHOWN)[number]; value: number; onChange: (v: number) => void }) {
  const [raw, setRaw] = useState(String(value));
  return (
    <label className="rate">
      <span className="rate-cur">{LABEL[currency]}</span>
      <input
        inputMode="decimal"
        value={raw}
        onChange={e => setRaw(e.target.value)}
        onBlur={() => {
          const v = parseAmount(raw);
          if (v > 0 && v !== value) onChange(v);
          else setRaw(String(value));
        }}
      />
      <span className="rate-uah">₴</span>
    </label>
  );
}
