// TODO 150 (AUDIT 2.4.201; owner, 2026-12-01: "loading must survive a NaN already stored").
import { isFromNewerVersion, type LocalFinancials } from "./localData";

/** Each list's figures that must be there. The ones that may be empty (a recurring total, an entry's safety net) aren't here. */
const FIGURES = {
  assets: ["value"],
  debts: ["openingBalance", "balance", "apr", "minPayment"],
  goals: ["targetAmount", "currentAmount"],
  recurring: ["amount"],
  trackedBalances: ["startingBalance"],
  transactions: ["amount"],
  wishlist: ["price"],
  trips: ["budgetUSD"],
  foreignEntries: ["amount"],
} as const satisfies Partial<Record<keyof LocalFinancials, readonly string[]>>;

/** Not a number, or what JSON keeps of one. A field that is missing altogether is an older copy's: its step's to fill. */
const unreadable = (v: unknown) => v === null || (typeof v === "number" && !Number.isFinite(v));

/**
 * The account with every figure that must be there readable: one stored as not-a-number reads as 0, so its row shows and
 * can be edited or removed; a month of net worth without a figure is left out. The same object when there's nothing to
 * read. It's done wherever stored or pulled data comes in, on both sides of a merge, so it's no edit: nothing is stamped,
 * and nothing is written by it (the next save carries it). A copy from newer code isn't this code's to read.
 */
export function readableNumbers(d: LocalFinancials): LocalFinancials {
  if (!d || typeof d !== "object" || isFromNewerVersion(d)) return d;
  let out = d;
  for (const [list, figures] of Object.entries(FIGURES)) {
    const rows: unknown = d[list as keyof typeof FIGURES];
    if (!Array.isArray(rows)) continue;
    const read = rows.map((r) => {
      const bad = r && typeof r === "object" ? figures.filter((f) => unreadable(r[f])) : [];
      return bad.length ? { ...r, ...Object.fromEntries(bad.map((f) => [f, 0])) } : r;
    });
    if (read.some((r, i) => r !== rows[i])) out = { ...out, [list]: read };
  }
  const months: unknown = d.netWorthHistory;
  if (Array.isArray(months) && months.some((m) => unreadable(m?.value))) {
    out = { ...out, netWorthHistory: d.netWorthHistory.filter((m) => !unreadable(m?.value)) };
  }
  return out;
}
