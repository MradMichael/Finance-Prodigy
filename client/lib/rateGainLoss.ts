// Gain or loss from rate changes (owner, 24 Dec 2026: "Continue the improvement"; plan docs/plans/rate-gain-loss.md).
// What the rate changes since payday did, in dollars, to what you hold outside dollars: each item priced at payday's
// rate and at today's. Typed rates only; reads only.
import { liveRateFor, rateOnFor, roundMoney, type LocalFinancials } from "./localData";
import { dollars } from "./figures";

export interface RateChange { usd: number; codes: string[] }

/** Null when no rate moved, or nothing is held outside dollars. A debt (`owed`) counts the other way. */
export function rateChangeSince(
  d: LocalFinancials, items: readonly { native: number; currency: string; owed: boolean }[], startISO: string,
): RateChange | null {
  let usd = 0;
  const codes: string[] = [];
  for (const i of items) {
    if (!i.currency || i.currency === "USD" || !(i.native !== 0)) continue;
    const now = liveRateFor(d, i.currency);
    const then = rateOnFor(d, i.currency, startISO);
    if (!now || !then || now === then) continue;
    const change = i.native / now - i.native / then;
    usd += i.owed ? -change : change;
    if (!codes.includes(i.currency)) codes.push(i.currency);
  }
  const rounded = roundMoney(usd);
  return codes.length > 0 && rounded !== 0 ? { usd: rounded, codes } : null;
}

/** The line under the Net worth figures (a draft for the owner's word). */
export function rateChangeLine(r: RateChange): string {
  const list = r.codes.length <= 1 ? r.codes.join("") : `${r.codes.slice(0, -1).join(", ")} and ${r.codes[r.codes.length - 1]}`;
  const by = dollars(Math.round(Math.abs(r.usd)));
  return r.usd < 0
    ? `Since payday, rate changes took ${by} off what you hold in ${list}.`
    : `Since payday, rate changes added ${by} to what you hold in ${list}.`;
}
