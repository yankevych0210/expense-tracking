import type { PeriodSummary } from './calc';
import { fmt } from './money';
import { fmtLong } from './dates';

export function summaryText(s: PeriodSummary) {
  const lines = [
    `📊 ${s.period.name} (${fmtLong(s.period.start, false)} – ${fmtLong(s.period.end)})`,
    '',
    `💰 На счетах: ${fmt(s.cashNow)}`,
    `🟢 Свободно до конца периода: ${fmt(s.free)}${s.daysLeft > 0 ? ` (≈ ${fmt(s.perDay)} в день, ${s.daysLeft} дн.)` : ''}`,
    '',
    `Доходы: получено ${fmt(s.gotIncome)} из ${fmt(s.planIncome)}, ещё придёт ${fmt(s.toReceive)}`,
    `Расходы: оплачено ${fmt(s.paidExpense)} из ${fmt(s.planExpense)}, осталось ${fmt(s.toPay)}`,
    s.unplannedExpense > 0 ? `Внеплановые траты: ${fmt(s.unplannedExpense)}` : '',
    `Выполнено статей: ${s.doneCount} из ${s.totalCount}`
  ];
  if (s.overdue.length) {
    lines.push('', `⚠️ Просрочено (${s.overdue.length}):`);
    s.overdue.slice(0, 8).forEach(v => lines.push(`• ${v.item.title} — ${fmt(v.remainingBase)}`));
  }
  return lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n').replace(/\n{3,}/g, '\n\n');
}

export async function shareOrCopy(text: string): Promise<'shared' | 'copied'> {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ text });
      return 'shared';
    } catch {
      /* пользователь закрыл — копируем */
    }
  }
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  return 'copied';
}
