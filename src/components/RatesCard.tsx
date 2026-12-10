import { useEffect, useState } from 'react';
import { ArrowRight, Landmark, RefreshCw } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { parseAmount } from '../lib/money';
import { fmtLong } from '../lib/dates';
import { fetchRates, PROVIDER_NAME, resolveRates, SIDE_NAME, type FetchedRates, type ForeignCurrency } from '../lib/rates';
import { recalcBaseAmounts, updateSettings } from '../db/ops';
import type { MonoSide, RateProvider, RatesSource, Settings } from '../db/types';
import { Button, SectionTitle, Segmented } from './ui';

const SHOWN: ForeignCurrency[] = ['USD', 'EUR', 'USDT'];
const LABEL: Record<ForeignCurrency, string> = { USD: '$ USD', EUR: '€ EUR', USDT: '₮ USDT' };
const SIDE_HINT: Record<MonoSide, string> = {
  buy: 'Покупка — сколько гривен банк даёт за 1 единицу валюты (если вы её продаёте).',
  sell: 'Продажа — сколько гривен стоит купить 1 единицу валюты.',
  mid: 'Средний — между покупкой и продажей.'
};
const num = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 2 });

/** Источник курсов с учётом старого поля ratesNbuDate (v0.6) */
export function ratesSourceOf(s: Settings): RatesSource | undefined {
  return s.ratesSource ?? (s.ratesNbuDate ? { provider: 'nbu', date: s.ratesNbuDate } : undefined);
}

function sourceText(src: RatesSource) {
  return src.provider === 'nbu'
    ? `Официальный курс НБУ на ${fmtLong(src.date, false)}`
    : `Курс Монобанка (${SIDE_NAME[src.side ?? 'buy']}) на ${fmtLong(src.date, false)}`;
}

export function RatesCard() {
  const { data } = useApp();
  const s = data.settings;
  const source = ratesSourceOf(s);
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState<RateProvider>(source?.provider ?? 'nbu');
  const [side, setSide] = useState<MonoSide>(source?.side ?? 'buy');
  const [fetched, setFetched] = useState<Partial<Record<RateProvider, FetchedRates>>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Загружаем выбранный источник при открытии и при переключении
  useEffect(() => {
    if (!open || fetched[provider]) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    // Состояние загрузки сбрасываем вместе с результатом: setFetched перезапускает эффект,
    // и отложенный .finally() уже считался бы отменённым
    fetchRates(provider).then(
      r => {
        if (cancelled) return;
        setFetched(f => ({ ...f, [provider]: r }));
        setLoading(false);
      },
      e => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : 'Не удалось получить курс');
        setLoading(false);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [open, provider, fetched]);

  const current = fetched[provider];
  const next = current ? resolveRates(current, side) : null;
  const same = next && SHOWN.every(c => next[c] === s.rates[c]);

  const close = () => {
    setOpen(false);
    setFetched({}); // в следующий раз — свежий курс
    setError('');
  };

  const apply = async () => {
    if (!current || !next) return;
    const src: RatesSource = { provider, date: current.date, ...(provider === 'mono' ? { side } : {}) };
    await updateSettings({ rates: { ...s.rates, ...next }, ratesSource: src, ratesNbuDate: undefined });
    close();
    ui.toast(`Курсы обновлены: ${PROVIDER_NAME[provider]}${provider === 'mono' ? `, ${SIDE_NAME[side]}` : ''}`);
  };

  return (
    <section className="card" id="rates">
      <SectionTitle
        action={
          !open && (
            <button type="button" className="link-btn" onClick={() => setOpen(true)}>
              <Landmark size={15} /> Обновить курс
            </button>
          )
        }
      >
        Курсы валют
      </SectionTitle>
      <p className="card-text">Используются для статей и счетов в валюте. Сколько гривен за 1 единицу:</p>

      {open ? (
        <div className="nbu-preview" role="group" aria-label="Обновление курса">
          <Segmented
            size="sm"
            ariaLabel="Источник курса"
            value={provider}
            onChange={setProvider}
            options={[
              { value: 'nbu', label: 'НБУ' },
              { value: 'mono', label: 'Монобанк' }
            ]}
          />
          {provider === 'mono' && (
            <>
              <Segmented
                size="sm"
                ariaLabel="Какой курс банка"
                value={side}
                onChange={setSide}
                options={[
                  { value: 'buy', label: 'Покупка' },
                  { value: 'sell', label: 'Продажа' },
                  { value: 'mid', label: 'Средний' }
                ]}
              />
              <p className="field-hint">{SIDE_HINT[side]}</p>
            </>
          )}

          {loading ? (
            <div className="nbu-head is-muted">
              <RefreshCw size={16} className="spin" /> Загружаю курс {PROVIDER_NAME[provider]}…
            </div>
          ) : error ? (
            <p className="sync-error">{error}</p>
          ) : current && next ? (
            <>
              <div className="nbu-head">
                <Landmark size={16} />
                {provider === 'nbu' ? `Курс НБУ на ${fmtLong(current.date)}` : `Монобанк, ${SIDE_NAME[side]} · ${fmtLong(current.date)}`}
              </div>
              <div className="nbu-rows">
                {SHOWN.map(c => {
                  const changed = next[c] !== s.rates[c];
                  return (
                    <div key={c} className="nbu-row">
                      <span className="nbu-cur">{LABEL[c]}</span>
                      <span className={`nbu-old${changed ? ' is-changed' : ''}`}>{num(s.rates[c])}</span>
                      <ArrowRight size={14} className="nbu-arrow" />
                      <span className={`nbu-new${changed ? ' is-changed' : ''}`}>{num(next[c])} ₴</span>
                      {c === 'USDT' && <span className="nbu-note">как доллар</span>}
                    </div>
                  );
                })}
              </div>
              {same && <p className="field-hint">Курсы уже совпадают.</p>}
            </>
          ) : null}

          <div className="sync-actions">
            <Button variant="ghost" onClick={close}>
              Отмена
            </Button>
            <Button variant="primary" onClick={apply} disabled={!next || !!same || loading}>
              Применить
            </Button>
          </div>
        </div>
      ) : (
        <div className="rates">
          {SHOWN.map(c => (
            // key с курсом — поле обновится, когда курс поменяется извне (банк, синхронизация)
            <RateInput
              key={`${c}:${s.rates[c]}`}
              currency={c}
              value={s.rates[c]}
              onChange={v => updateSettings({ rates: { ...s.rates, [c]: v }, ratesSource: undefined, ratesNbuDate: undefined })}
            />
          ))}
        </div>
      )}
      {!open && source && (
        <p className="rates-src">
          <Landmark size={13} /> {sourceText(source)}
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

function RateInput({ currency, value, onChange }: { currency: ForeignCurrency; value: number; onChange: (v: number) => void }) {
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
