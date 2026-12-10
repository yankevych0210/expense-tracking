import { createContext, useContext } from 'react';
import type { AppData, PeriodSummary } from './calc';
import type { Period } from '../db/types';

export interface Ctx {
  data: AppData;
  period: Period | undefined;
  summary: PeriodSummary | undefined;
}

export const AppContext = createContext<Ctx | null>(null);

export function useApp(): Ctx {
  const c = useContext(AppContext);
  if (!c) throw new Error('AppContext отсутствует');
  return c;
}
