import { CURRENCY } from '@/config/app';

/** The signed-in company's currency (falls back to the app default). Set by CompanySwitcher. */
let activeCurrency = CURRENCY;
export function setActiveCurrency(currency: string | null | undefined): void {
  activeCurrency = currency?.trim() || CURRENCY;
}

type Numeric = number | string | null | undefined;

const num = (v: Numeric) => Number(v ?? 0) || 0;

export function money(v: Numeric): string {
  return `${activeCurrency} ${num(v).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

/** Short form for tight spaces (charts, small cards): 1.2M, 45K. */
export function compact(v: Numeric): string {
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(num(v));
}

export function qty(v: Numeric, unit?: string): string {
  const n = num(v).toLocaleString('en-US', { maximumFractionDigits: 3 });
  return unit ? `${n} ${unit}` : n;
}

export function dateTime(v: string | Date): string {
  return new Date(v).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function date(v: string | Date): string {
  return new Date(v).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "TRANSFER_IN" -> "Transfer in". */
export function label(v: string): string {
  const s = v.replace(/_/g, ' ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
