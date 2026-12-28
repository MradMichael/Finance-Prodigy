// Where savings are kept (docs/plans/savings-kept-in.md): a goal or the safety net can name the tracked balance its money
// sits in, so net worth counts that money once, in the balance.
import {
  countedTransactions, isAfterBalanceBaseline, liveRateFor, toUSDOn, roundMoney,
  type LocalFinancials, type StoredTransaction, type TrackedBalance,
} from "./localData";
import { isMissing } from "./amount";

/** A tracked balance's id; null when it's kept somewhere ESSA doesn't track; absent until it's said. */
export type KeptIn = string | null | undefined;

const found = (d: Pick<LocalFinancials, "trackedBalances">, keptIn: KeptIn): TrackedBalance | undefined =>
  keptIn ? (d.trackedBalances ?? []).find((b) => b.id === keptIn) : undefined;

/** Whether it's been said. A balance deleted since is no answer. */
export const keptInSaid = (d: Pick<LocalFinancials, "trackedBalances">, keptIn: KeptIn): boolean => keptIn === null || found(d, keptIn) !== undefined;

/** The tracked balance the money is counted in: null when it isn't in one, or that one has no figure or no rate to count it by. */
export function keptAccount(d: Pick<LocalFinancials, "trackedBalances" | "lbpRate" | "rates">, keptIn: KeptIn): TrackedBalance | null {
  const tb = found(d, keptIn);
  return tb && !isMissing(tb.startingBalance) && liveRateFor(d, tb.currency || "USD") !== null ? tb : null;
}

/** Money saved into a tracked balance: the amount, in the currency it was paid in, and its day. */
export interface SavedInto { amount: number; currency: string; day: string }

/**
 * What saving toward a goal or the safety net kept in this balance put into it since its last check, up to a day (`upTo`)
 * when one is given. Only money paid in cash or by card: "other" doesn't say it came from anywhere, so it may never have
 * left this balance. A correction has no amount, and spending from the safety net leaves the balance that paid.
 */
export function savedInto(
  tb: Pick<TrackedBalance, "id" | "startingDate" | "startingAt" | "startingImportId">, d: LocalFinancials, upTo?: string,
): SavedInto[] {
  const goals = new Set((d.goals ?? []).filter((g) => g.keptIn === tb.id).map((g) => g.id));
  const safetyNet = d.safetyNetKeptIn === tb.id;
  if (goals.size === 0 && !safetyNet) return [];
  const out: SavedInto[] = [];
  for (const t of countedTransactions(d.transactions ?? [])) {
    if (t.bucket !== "SAVINGS" || !(t.amount > 0) || (t.paymentMethod !== "cash" && t.paymentMethod !== "card")) continue;
    if ((upTo !== undefined && t.date > upTo) || !isAfterBalanceBaseline(t, tb)) continue;
    if (t.goalId != null && goals.has(t.goalId)) out.push({ amount: t.amount, currency: t.currency, day: t.date });
    else if (safetyNet && (t.efAmount ?? 0) > 0) out.push(safetyNetShare(t, t.amount, d));
  }
  return out;
}

/** The part of an entry that went to the safety net: the entry as it was paid when that's all of it, else its dollars. */
function safetyNetShare(t: StoredTransaction, amount: number, d: LocalFinancials): SavedInto {
  const whole = roundMoney(toUSDOn(d, amount, t.currency, t.date) ?? 0);
  return Math.abs(whole - t.efAmount!) < 0.01 ? { amount, currency: t.currency, day: t.date } : { amount: t.efAmount!, currency: "USD", day: t.date };
}

/** Every sentence and choice this adds. Drafts for the owner's word. */
export const KEPT_IN = {
  label: "Kept in",
  safetyNetLabel: "Safety net kept in",
  unsaid: "Not said yet",
  apart: "Not in a tracked balance",
  help: "If this money sits in a balance you track, pick it. Net worth then counts it once, there.",
  twice: (names: string[]) => `${listed(names)}: if this money sits in a balance you track, it's counted twice. Say where it's kept.`,
  includes: (items: string[]) => `Includes ${listed(items)}`,
  short: (name: string, holds: string, kept: string) => `${name} holds ${holds}, less than the ${kept} kept in it. Net worth goes by what it holds. Worth a check in Balance Check.`,
} as const;

function listed(xs: string[]): string {
  return xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}
