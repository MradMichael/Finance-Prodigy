// Currencies phase 7b (docs/plans/currencies-phase-7.md; owner, 21 Dec 2026: "Build everything till the end"): the rate
// history and the devaluation stress test for a currency beyond USD and LBP, from its own dated rate log.
// Rates are units of the currency per 1 USD (currencyBook.ts), so a higher rate is a weaker currency.
import { CURRENCY_FROM_START, type RateBook } from "./currencyBook";
import { cycleKeyForISO, type CycleKey, type Payday } from "./period";

/** One line of a currency's rate history: the cycle, and the last rate set in it. */
export type CycleRate = { ym: CycleKey; value: number };

/**
 * A currency's dated log as one line per cycle that has a rate entry, newest first, as the lira's history goes. The first
 * rate covers the days before it (it is logged from 1970-01-01), so it is shown in the cycle the currency was added.
 */
export function ratesByCycle(book: RateBook | undefined, addedAt: string, payday: Payday): CycleRate[] {
  if (!book) return [];
  const byCycle = new Map<CycleKey, number>();
  for (const e of [...book.log].sort((a, b) => a.from.localeCompare(b.from))) {
    const day = e.from === CURRENCY_FROM_START ? addedAt : e.from;
    if (Number.isFinite(e.value) && e.value > 0) byCycle.set(cycleKeyForISO(day.slice(0, 10), payday), e.value);
  }
  return [...byCycle.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([ym, value]) => ({ ym, value }));
}

/** What `native` units are worth in dollars at a rate of `rate` per $1; 0 for no usable rate. */
export function worthAt(native: number, rate: number): number {
  return Number.isFinite(rate) && rate > 0 ? native / rate : 0;
}

/** The stress slider's step for a rate: about a hundredth of it, one significant figure (0.92 → 0.009). */
export function stressStep(rate: number): number {
  return rate > 0 ? Number((rate / 100).toPrecision(1)) : 1;
}

/** The change from `before` to `after`, in percent; positive means the currency weakened against the dollar. */
export function rateChangePct(before: number, after: number): number | null {
  return before > 0 ? ((after - before) / before) * 100 : null;
}
