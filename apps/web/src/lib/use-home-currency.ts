'use client';

import { financeSettings } from './operations';
import { useData } from './use-data';

/** The workspace's home currency, which quotes, contracts and invoices to customers are in. USD until it loads. */
export function useHomeCurrency() {
  return useData('finance-settings', () => financeSettings(), null).data?.homeCurrency ?? 'USD';
}
