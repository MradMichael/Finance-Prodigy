// Payday exchange plan (owner, 24 Dec 2026: "Continue the improvement"; feature 2 of the ESSA deep dive; plan
// docs/plans/payday-exchange.md). Dollars to change into lira for the lira bills before the next payday, less the lira
// cash already held, at the typed rate. Reads only; nothing is fetched.
import { dollars, signed } from "./figures";

export interface ExchangePlan { liraNeeded: number; liraOnHand: number; dollars: number }

const LBP = (n: number) => signed("L£", n, 0);

/** Null when there's nothing to change: no lira bills, no rate, or the lira on hand already covers them. */
export function exchangePlan({ liraBills, liraOnHand, rate }: { liraBills: readonly number[]; liraOnHand: number; rate: number }): ExchangePlan | null {
  const liraNeeded = liraBills.reduce((s, x) => s + (x > 0 ? x : 0), 0);
  const onHand = Math.max(0, liraOnHand);
  if (!(liraNeeded > 0) || !(rate > 0) || onHand >= liraNeeded) return null;
  // Rounded up, so the lira bought covers the bills.
  return { liraNeeded, liraOnHand: onHand, dollars: Math.ceil((liraNeeded - onHand) / rate) };
}

/** The Payday plan's line (a draft for the owner's word). */
export function exchangeLine(p: ExchangePlan, rate: number): string {
  const held = p.liraOnHand > 0 ? `With ${LBP(p.liraOnHand)} on hand, change` : "Change";
  return `Lira bills before payday come to ${LBP(p.liraNeeded)}. ${held} about ${dollars(p.dollars)} at ${LBP(rate)}.`;
}
