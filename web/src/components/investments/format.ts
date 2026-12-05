import { formatCurrency } from "@/lib/utils/format";

/** "+₹1,200" / "−₹300": a gain or loss with its sign. */
export const signedMoney = (n: number) => (n === 0 ? formatCurrency(0) : `${n < 0 ? "−" : "+"}${formatCurrency(Math.abs(n))}`);

/** 0.1234 -> "12.3%". Null (not enough data to work it out) shows a dash. */
export const percent = (fraction: number | null) =>
  fraction == null ? "—" : `${fraction < 0 ? "−" : ""}${(Math.abs(fraction) * 100).toFixed(1)}%`;

/** Unrealised gain as a share of what is still held, or null with nothing held. */
export const gainShare = (unrealised: number, costHeld: number) => (costHeld > 0 ? unrealised / costHeld : null);

export const gainClass = (n: number) => (n > 0 ? "text-accent" : n < 0 ? "text-negative" : "text-ink-soft");

const UNITS = /^\d{1,12}(\.\d{1,6})?$/;
/** Units and unit prices: positive, up to six decimals. */
export const isValidDecimal = (s: string) => UNITS.test(s.trim()) && Number(s) > 0;
