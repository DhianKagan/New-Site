export interface ExchangeRateDisplayMeta {
  rate: number | null;
  source: 'company' | 'nbu' | 'fallback';
  nbuRate: number | null;
  nbuDate: string;
}

export function formatUahFromUsd(amountUsd: number, usdUahRate: number | null): string {
  const effectiveRate = usdUahRate && Number.isFinite(usdUahRate) && usdUahRate > 0 ? usdUahRate : 42;
  return new Intl.NumberFormat('uk-UA', {
    style: 'currency',
    currency: 'UAH',
    maximumFractionDigits: 0,
  }).format(Math.round(amountUsd * effectiveRate));
}
