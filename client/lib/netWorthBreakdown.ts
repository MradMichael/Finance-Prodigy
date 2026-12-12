// Net worth breakdown (owner, 2026-12-12: "Can you do the where does the asset comes from?"): each item behind the two
// figures on the Net worth card. The card's totals are summed from these items, so the list and the totals can't disagree.
import type { LocalFinancials } from "./localData";

export type NetWorthItemKind = "safetyNet" | "goal" | "asset" | "tracked" | "debt";

export interface NetWorthItem {
  kind: NetWorthItemKind;
  id: string;
  name: string;
  /** In its own currency. A tracked balance below zero is listed under liabilities as the amount owed (a positive figure). */
  native: number;
  currency: string;
  /** Units of `currency` per $1 today, the rate net worth uses. Null for USD, and for a currency with no rate set. */
  rate: number | null;
  /** A currency with no rate set: left out of the total (its dollar figure is 0), as net worth has always left it out. */
  noRate: boolean;
  /** Its dollar figure at today's rate, unrounded. */
  usd: number;
  /** Whole dollars, as the list shows it. A list's figures add up exactly to its total on the card. */
  shown: number;
}

export interface NetWorthBreakdown {
  assets: NetWorthItem[];
  liabilities: NetWorthItem[];
  /** Unrounded sums of the items' dollar figures: the card's Assets and Liabilities, before rounding. */
  assetsUSD: number;
  liabilitiesUSD: number;
}

export interface NetWorthInput {
  data: LocalFinancials;
  efBalance: number;
  debtBalance: (id: string) => number;
  tracked: { id: string; name: string; currency: string; nowNative: number }[];
}

/** Whole-dollar figures for `values` that add up exactly to Math.round of their sum (largest remainder). */
export function shownWholeDollars(values: number[]): number[] {
  return values.map(() => 0);
}

export function netWorthBreakdown(_input: NetWorthInput): NetWorthBreakdown {
  return { assets: [], liabilities: [], assetsUSD: 0, liabilitiesUSD: 0 };
}
