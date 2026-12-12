import { liveRateFor, type LocalFinancials } from "./localData";

// Checks run on an amount before it is stored (session 42, owner-approved).

/**
 * Below this many lira, an entry is more likely a USD amount typed with the
 * currency left on LBP (L£400 is about $0.004). Tuned to LBP's ~89,500/USD
 * magnitude. Phase 9-N, phase 3: looksLikeMistyped makes it currency-relative,
 * here, in the one place every entry path asks; LBP's own stays exactly 500.
 */
export const LBP_MISTYPE_THRESHOLD = 500;

/** The lira rate LBP_MISTYPE_THRESHOLD was tuned at: another currency's threshold is 500 scaled by its rate against this. */
export const MISTYPE_REFERENCE_RATE = 89_500;
/** 9-N phase 3: a currency under this many units per dollar is never questioned (SAR 400 is a real amount). */
export const MISTYPE_MIN_RATE = 1_000;

/**
 * An entry's description as stored: what was typed, trimmed, or the type's own name when nothing was ("Needs",
 * "Transfer"). D-a (owner, session 56): the entry form and the edit sheet both call this, so a blank description
 * can't be refused in one place and named in the other again.
 */
export function entryDescription(typed: string, bucket: string): string {
  return typed.trim() || bucket.charAt(0) + bucket.slice(1).toLowerCase();
}

/**
 * Whether to ask "did you mean USD?" before storing this amount. Item 4 (owner, session 57): never at 0. A correction
 * row is stored at 0 on purpose (its change is in its own field), and 0 isn't a mistyped amount; of the four callers
 * only the edit sheet can pass 0 (the entry form and Goals refuse it first).
 */
export function looksLikeMistypedLbp(amount: number, currency: string): boolean {
  return currency === "LBP" && looksLikeMistyped(amount, "LBP", null);
}

/**
 * 9-N phase 3 (plan "ESSA beyond two currencies"): the same question for any currency. LBP: below exactly L£500, as
 * before, whatever its rate. Another currency only at 1,000 or more units per dollar, below 500 × its rate ÷ 89,500
 * (IRR at 42,000: 234.6). Never at 0 (item 4), and never without a rate to compare against. Asking it for another
 * currency in the entry paths, and the dialog's wording for one, wait for multi-currency entry (phase 4).
 */
export function looksLikeMistyped(amount: number, currency: string, ratePerUSD: number | null): boolean {
  if (!(amount > 0)) return false;
  if (currency === "LBP") return amount < LBP_MISTYPE_THRESHOLD;
  if (ratePerUSD === null || !(ratePerUSD >= MISTYPE_MIN_RATE)) return false;
  return amount < (LBP_MISTYPE_THRESHOLD * ratePerUSD) / MISTYPE_REFERENCE_RATE;
}

/**
 * 9-N phase 4b: looksLikeMistyped for an entry in any currency, against that currency's live rate: what every entry
 * path asks now. LBP exactly as looksLikeMistypedLbp; USD and a currency under 1,000 per dollar never.
 */
export function looksLikeMistypedIn(d: Pick<LocalFinancials, "lbpRate" | "rates">, amount: number, currency: string): boolean {
  return looksLikeMistyped(amount, currency, currency === "LBP" ? null : liveRateFor(d, currency));
}
