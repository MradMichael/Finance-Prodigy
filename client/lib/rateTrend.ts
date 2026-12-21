// Currencies phase 7b (docs/plans/currencies-phase-7.md; owner, 21 Dec 2026: "Build everything till the end"): the rate
// history and the devaluation stress test for a currency beyond USD and LBP, from its own dated rate log.
// Rates are units of the currency per 1 USD (currencyBook.ts), so a higher rate is a weaker currency.
import type { RateBook } from "./currencyBook";

/** One line of a currency's rate history: the month (YYYY-MM) and the last rate in effect that month. */
export type MonthRate = { ym: string; value: number };

/** A currency's dated log as one line per month that has a rate entry, newest first. Stub (red first). */
export function monthlyRates(_book: RateBook | undefined, _addedAt: string): MonthRate[] {
  return [];
}

/** What `native` units are worth in dollars at a rate of `rate` per $1; 0 for no usable rate. Stub (red first). */
export function worthAt(_native: number, _rate: number): number {
  return 0;
}

/** The stress slider's step for a rate: about a hundredth of it, one significant figure (0.92 → 0.009). Stub (red first). */
export function stressStep(_rate: number): number {
  return 1;
}

/** The change from `before` to `after`, in percent; positive means the currency weakened against the dollar. Stub (red first). */
export function rateChangePct(_before: number, _after: number): number | null {
  return null;
}
