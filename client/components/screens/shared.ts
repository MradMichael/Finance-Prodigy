import type { CSSProperties } from "react";
import type { Currency, StoredTransaction } from "../../lib/localData";
import { AMOUNT_MISSING, isMissing } from "../../lib/amount";
import { currencyMeta } from "../../lib/currencyBook";
import { inCurrency, signed, symbolShown } from "../../lib/figures";

// "conflict" (2.4.38): the server's data has moved on since this device
// last synced -- a real conflict, not a transient failure, so it's kept
// distinct from "offline" (which a plain retry can resolve on its own).
//
// "offline" vs "unreachable" (owner, 2026-10-07): "Offline" only when the
// device is actually offline (navigator.onLine false). Any other failure -- a
// server error, a wait that ran out, a network error while the browser
// believes it's online -- is "unreachable", "Couldn't reach backup".
export type SyncStatus = "idle" | "syncing" | "synced" | "offline" | "unreachable" | "conflict";

export type Screen = "overview" | "budget" | "setup" | "finances" | "transactions" | "categories" | "goals" | "debts" | "recurring" | "projections" | "journey" | "currency" | "trips" | "balancecheck" | "wishlist" | "statistics" | "report" | "daily" | "afford" | "yearly" | "lent";

export const NAV: { key: Screen; label: string; icon: string }[] = [
  { key: "overview",     label: "Overview",     icon: "◉" },
  { key: "budget",       label: "Budget",       icon: "◫" },
  { key: "setup",        label: "Setup",        icon: "⚙" },
  { key: "finances",     label: "My Finances",  icon: "✎" },
  { key: "transactions", label: "Transactions", icon: "≡" },
  { key: "categories",   label: "Categories",   icon: "▦" },
  { key: "goals",        label: "Goals",        icon: "◎" },
  { key: "wishlist",     label: "Wishlist",     icon: "✧" },
  { key: "debts",        label: "Debts",        icon: "⌁" },
  { key: "lent",         label: "Money you lent", icon: "⇠" }, // docs/plans/money-lent.md (owner, 2026-12-21): label drafted, waiting for the owner
  { key: "recurring",    label: "Recurring",    icon: "↻" },
  { key: "yearly",       label: "Yearly costs", icon: "▣" }, // docs/plans/yearly-set-aside.md (owner, 2026-12-21): label drafted, waiting for the owner
  { key: "projections",  label: "Projections",  icon: "↗" },
  { key: "afford",       label: "Can I afford it?", icon: "?" }, // docs/plans/can-i-afford-it.md (owner, 2026-12-21): label drafted, waiting for the owner
  { key: "daily",        label: "Day by day",   icon: "▮" }, // plan D (approved 2026-12-11): label drafted, waiting for the owner
  { key: "statistics",   label: "Statistics",   icon: "▤" },
  { key: "report",       label: "Monthly report", icon: "▥" }, // F4 (session 56, held): title approved
  { key: "journey",      label: "Journey",      icon: "✦" },
  { key: "currency",     label: "Currency",     icon: "⇄" },
  { key: "trips",        label: "Trips",        icon: "✈" }, // travel slice 2 (merged in session 19, 15d791f): label approved in session 17
  { key: "balancecheck", label: "Balance Check", icon: "🔍" },
];

export const SERIF: CSSProperties = { fontFamily: "Spectral, Georgia, serif" };
export const NUMS:  CSSProperties = { fontVariantNumeric: "tabular-nums" };
// TODO 152: never $0 for a missing figure
export const money  = (n: number | null, d = 0) => isMissing(n) ? AMOUNT_MISSING : inCurrency(n, "USD", d);
/** A record's own amount in its own currency -- for a native-currency figure, not a cross-record USD total (use money() for those). */
// Session 52 (owner, R12): a negative amount reads "-$2,336.78", the sign before the symbol (it read "$-2,336.78"),
// as money() does. Negative zero is zero.
export const fmtCur = (amt: number | null, cur: Currency) => {
  if (isMissing(amt)) return AMOUNT_MISSING; // TODO 152: never $0 for a missing figure
  if (cur === "LBP") return signed("L£", amt, 0);
  if (!cur || cur === "USD") return signed("$", amt, 2, 2);
  // 9-N phase 4a: any other currency in its own symbol and decimals; a symbol of letters (KWD, CHF) takes a space.
  const { symbol, decimals } = currencyMeta(cur);
  return signed(symbol, amt, decimals, decimals);
};
/** 9-N phase 4a: a currency's own symbol ("$", "L£", "€", "KWD"). */
export const currencySign = (cur: string | undefined) => symbolShown(currencyMeta(cur ?? "USD").symbol);
/**
 * An entry's figure as a list shows it. A balance correction moves no money (its amount is 0), so it shows how far it moved
 * the balance, with its sign: the safety net's in dollars, a goal's or a debt's in its own currency.
 */
export const entryFigure = (t: Pick<StoredTransaction, "amount" | "currency" | "efAmount" | "debtAdjustment" | "goalAmount">): string => {
  const currency = t.currency ?? "USD";
  // A debt's correction is taken off what's owed (derivedDebtBalance).
  const [moved, cur] = t.debtAdjustment ? [-t.debtAdjustment, currency] : t.goalAmount ? [t.goalAmount, currency] : [t.efAmount ?? 0, "USD" as Currency];
  return t.amount === 0 && moved ? `${moved > 0 ? "+" : ""}${fmtCur(moved, cur)}` : fmtCur(t.amount, currency);
};
