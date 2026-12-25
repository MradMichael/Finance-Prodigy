// Net worth breakdown (owner, 2026-12-12: "Can you do the where does the asset comes from?"): each item behind the two
// figures on the Net worth card. The card's totals are summed from these items, so the list and the totals can't disagree.
import { goalProgress, liveRateFor, makeToUSDLive, type LocalFinancials } from "./localData";
import { orZero } from "./amount";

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
  /**
   * Cash below zero (docs/plans/cash-recount.md): cash in hand can't be below zero, so it's a logging slip, not money
   * owed. Left out of both lists and both totals; `native` and `usd` keep their sign (below zero).
   */
  recount: NetWorthItem[];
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

/**
 * A tracked balance as the lists above show it, in whole dollars at today's rate: below zero when it's owed or needs a
 * recount, 0 when it's empty. Home's "(expected)" line reads it, so the two can't disagree. Balance Check compares
 * against `balanceChecks[].expected` instead, each entry at its own day's rate.
 */
export function trackedShown(b: Pick<NetWorthBreakdown, "assets" | "liabilities" | "recount">, id: string): number {
  const own = (i: NetWorthItem) => i.kind === "tracked" && i.id === id;
  const held = b.assets.find(own) ?? b.recount.find(own);
  const owed = b.liabilities.find(own);
  const whole = held ? held.shown : owed ? -owed.shown : 0;
  return whole === 0 ? 0 : whole; // never -0, which would read "-$0"
}

/** Whole-dollar figures for `values` that add up exactly to Math.round of their sum (largest remainder). */
export function shownWholeDollars(values: number[]): number[] {
  const target = Math.round(values.reduce((s, v) => s + v, 0));
  const floors = values.map((v) => Math.floor(v));
  let left = target - floors.reduce((s, v) => s + v, 0);
  // The dollars rounding leaves over go to the biggest shares of cents, the first item on a tie.
  const order = values.map((v, i) => ({ i, cents: v - Math.floor(v) })).sort((a, b) => b.cents - a.cents || a.i - b.i);
  const shown = [...floors];
  for (const { i } of order) {
    if (left <= 0) break;
    shown[i] += 1;
    left -= 1;
  }
  return shown;
}

type Draft = Omit<NetWorthItem, "shown">;

/**
 * The items behind the card, from the same figures net worth has always used: the safety net, what each goal has saved,
 * each asset's value, each tracked balance's figure today (above zero an asset, below zero owed) and each debt's
 * balance, each in dollars at today's rate (makeToUSDLive). An item worth nothing is left out of the list.
 */
export function netWorthBreakdown({ data, efBalance, debtBalance, tracked }: NetWorthInput): NetWorthBreakdown {
  const toUSD = makeToUSDLive(data);
  const item = (kind: NetWorthItem["kind"], id: string, name: string, native: number, currency: string | undefined): Draft => {
    const code = currency || "USD";
    const rate = code === "USD" ? null : liveRateFor(data, code);
    const noRate = code !== "USD" && rate === null;
    return { kind, id, name, native, currency: code, rate, noRate, usd: toUSD(native, code) };
  };
  const assets: Draft[] = [
    item("safetyNet", "safety-net", "Safety net", efBalance, "USD"),
    ...data.goals.map((g) => item("goal", g.id, g.name, goalProgress(g, data), g.currency)),
    ...data.assets.map((a) => item("asset", a.id, a.name, orZero(a.value), a.currency)),
    ...tracked.filter((b) => b.nowNative > 0).map((b) => item("tracked", b.id, b.name, b.nowNative, b.currency)),
  ];
  const isCash = (id: string) => (data.trackedBalances ?? []).find((t) => t.id === id)?.paymentMethod === "cash";
  const liabilities: Draft[] = [
    ...data.debts.map((d) => item("debt", d.id, d.name, debtBalance(d.id), d.currency)),
    ...tracked.filter((b) => b.nowNative < 0 && !isCash(b.id)).map((b) => item("tracked", b.id, b.name, -b.nowNative, b.currency)),
  ];
  const recount: NetWorthItem[] = tracked.filter((b) => b.nowNative < 0 && isCash(b.id))
    .map((b) => item("tracked", b.id, b.name, b.nowNative, b.currency))
    .map((x) => ({ ...x, shown: Math.round(x.usd) }));
  const finish = (list: Draft[]): { items: NetWorthItem[]; usd: number } => {
    const kept = list.filter((x) => x.native !== 0);
    const usd = kept.reduce((s, x) => s + x.usd, 0); // summed in the order net worth always added them
    kept.sort((a, b) => b.usd - a.usd); // stable: the same figure keeps its order
    const shown = shownWholeDollars(kept.map((x) => x.usd));
    return { items: kept.map((x, i) => ({ ...x, shown: shown[i] })), usd };
  };
  const a = finish(assets);
  const l = finish(liabilities);
  return { assets: a.items, liabilities: l.items, recount, assetsUSD: a.usd, liabilitiesUSD: l.usd };
}
