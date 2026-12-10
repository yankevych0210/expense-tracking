import { useUI } from '../lib/store';
import { TxSheet } from './TxSheet';
import { RemindersSheet } from './RemindersSheet';
import { FreeSheet } from './FreeSheet';
import { PlanSheet } from './PlanSheet';
import { AccountSheet, BalanceSheet, CategorySheet, ConfirmSheet, InstallmentSheet, PeriodSheet, PeriodsSheet } from './MiscSheets';

/** Одна шторка за раз; key сбрасывает состояние формы при смене объекта */
export function SheetHost() {
  const { sheet } = useUI();
  if (!sheet) return null;
  switch (sheet.type) {
    case 'tx':
      return <TxSheet key={sheet.tx?.id ?? 'new-tx'} tx={sheet.tx} preset={sheet.preset} />;
    case 'plan':
      return <PlanSheet key={sheet.item?.id ?? 'new-plan'} item={sheet.item} preset={sheet.preset} />;
    case 'account':
      return <AccountSheet key={sheet.account?.id ?? 'new-acc'} account={sheet.account} />;
    case 'balance':
      return <BalanceSheet account={sheet.account} balance={sheet.balance} />;
    case 'category':
      return <CategorySheet key={sheet.category?.id ?? 'new-cat'} category={sheet.category} kind={sheet.kind} />;
    case 'period':
      return <PeriodSheet key={sheet.period?.id ?? 'new-period'} period={sheet.period} />;
    case 'periods':
      return <PeriodsSheet />;
    case 'reminders':
      return <RemindersSheet />;
    case 'free':
      return <FreeSheet />;
    case 'installment':
      return <InstallmentSheet key={sheet.installment?.id ?? 'new-inst'} installment={sheet.installment} />;
    case 'confirm':
      return <ConfirmSheet {...sheet} />;
  }
}
