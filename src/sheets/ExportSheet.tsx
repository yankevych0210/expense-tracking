import { useMemo, useState } from 'react';
import { ClipboardCopy, Download, ExternalLink } from 'lucide-react';
import { useApp } from '../lib/context';
import { ui } from '../lib/store';
import { buildTable, defaultFormat, fileName, toCSV, toDelimited, type CsvFormat, type Dataset, type Scope } from '../lib/export';
import { deliverFile } from '../lib/reminders';
import { plural } from '../lib/dates';
import { Button, Field, Segmented, Sheet } from '../components/ui';

type FormatKey = 'excel' | 'plain';
const FORMATS: Record<FormatKey, CsvFormat> = { excel: { sep: ';', decimal: ',' }, plain: { sep: ',', decimal: '.' } };

/** Экспорт таблиц: CSV-файл или копирование для вставки в Google Таблицы */
export function ExportSheet() {
  const { data, period } = useApp();
  const [dataset, setDataset] = useState<Dataset>('transactions');
  const [scope, setScope] = useState<Scope>(period?.id ?? 'all');
  const [format, setFormat] = useState<FormatKey>(defaultFormat().decimal === ',' ? 'excel' : 'plain');
  const [copied, setCopied] = useState(false);
  const periods = [...data.periods].sort((a, b) => (a.start < b.start ? 1 : -1));
  const scoped = dataset === 'transactions' || dataset === 'plan';
  const table = useMemo(() => buildTable(data, dataset, scoped ? scope : 'all'), [data, dataset, scope, scoped]);
  const f = FORMATS[format];
  const empty = table.rows.length === 0;

  const download = async () => {
    const r = await deliverFile(toCSV(table, f), fileName(table, data, scoped ? scope : 'all'), 'text/csv', `Копилка — ${table.title}`);
    if (r !== 'cancelled') ui.toast(r === 'shared' ? 'Файл готов' : 'Файл CSV скачан');
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(toDelimited(table, { sep: '\t', decimal: f.decimal }));
      setCopied(true);
      ui.toast(`Скопировано: ${table.rows.length} ${plural(table.rows.length, 'строка', 'строки', 'строк')}`);
    } catch {
      ui.toast('Не удалось скопировать — скачайте CSV');
    }
  };

  return (
    <Sheet
      open
      onClose={ui.close}
      size="sm"
      title="Экспорт в таблицу"
      footer={
        <>
          <Button variant="soft" size="lg" block onClick={copy} disabled={empty}>
            <ClipboardCopy size={17} /> Копировать
          </Button>
          <Button variant="primary" size="lg" block onClick={download} disabled={empty}>
            <Download size={17} /> Скачать CSV
          </Button>
        </>
      }
    >
      <div className="form">
        <Field label="Что выгрузить" group>
          <Segmented
            value={dataset}
            onChange={d => (setDataset(d), setCopied(false))}
            ariaLabel="Что выгрузить"
            options={[
              { value: 'transactions', label: 'Операции' },
              { value: 'plan', label: 'План' },
              { value: 'accounts', label: 'Счета' },
              { value: 'goals', label: 'Цели' }
            ]}
          />
        </Field>
        {scoped && (
          <Field label="Период">
            <select className="input" value={scope} onChange={e => (setScope(e.target.value), setCopied(false))}>
              {periods.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              <option value="all">Всё время</option>
            </select>
          </Field>
        )}
        <Field label="Формат" group>
          <Segmented
            value={format}
            onChange={setFormat}
            ariaLabel="Формат чисел"
            options={[
              { value: 'excel', label: '1234,50 · Excel' },
              { value: 'plain', label: '1234.50' }
            ]}
          />
          <span className="field-hint">
            {format === 'excel'
              ? 'Десятичная запятая и «;» между полями — так файл сразу откроется в Excel и Google Таблицах с украинскими или русскими настройками.'
              : 'Десятичная точка и «,» между полями — для английских настроек, Numbers и программ учёта.'}
          </span>
        </Field>

        <div className="export-preview">
          <div className="export-meta">
            {empty ? 'Нет данных' : `${table.rows.length} ${plural(table.rows.length, 'строка', 'строки', 'строк')} · ${table.headers.length} столбцов`}
          </div>
          {!empty && (
            <div className="export-table-wrap">
              <table className="export-table">
                <thead>
                  <tr>
                    {table.headers.map(h => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.slice(0, 4).map((r, i) => (
                    <tr key={i}>
                      {r.map((c, j) => (
                        <td key={j} className={typeof c === 'number' ? 'is-num' : ''}>
                          {typeof c === 'number' ? (f.decimal === ',' ? String(Math.round(c * 100) / 100).replace('.', ',') : String(Math.round(c * 100) / 100)) : (c ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className={`export-gs${copied ? ' is-copied' : ''}`}>
          <strong>В Google Таблицы</strong>
          <ol>
            <li>Нажмите «Копировать».</li>
            <li>Откройте новую таблицу и вставьте: ⌘V на Mac, Ctrl+V на компьютере, «Вставить» на телефоне.</li>
          </ol>
          <a className="link-btn" href="https://sheets.new" target="_blank" rel="noopener noreferrer">
            Открыть новую Google Таблицу <ExternalLink size={14} />
          </a>
          <span className="field-hint">Или: Файл → Импорт → загрузите скачанный CSV. Данные никуда не отправляются — файл создаётся на этом устройстве.</span>
        </div>
      </div>
    </Sheet>
  );
}
