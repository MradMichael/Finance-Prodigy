// Where savings are kept (docs/plans/savings-kept-in.md): a goal or the safety net can name the tracked balance its money
// sits in, so net worth counts that money once, in the balance.
import {
  countedTransactions, isAfterBalanceBaseline, liveRateFor, movesTrackedBalance, toUSDOn, roundMoney,
  type CountedTransaction, type LocalFinancials, type StoredTransaction, type TrackedBalance,
} from "./localData";
import { isMissing } from "./amount";
import { listed } from "./phrases";
import { t } from "./words";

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

/** Money that came into a tracked balance: the amount, in the currency it was paid in, and its day. */
export interface CameIn { amount: number; currency: string; day: string }

type Balance = Pick<TrackedBalance, "id" | "paymentMethod" | "cardId" | "currency" | "startingDate" | "startingAt" | "startingImportId">;

/** What savings brought into this balance since its last check, up to a day (`upTo`) when one is given. */
export const savingsCameIn = (tb: Balance, d: LocalFinancials, upTo?: string): CameIn[] => [...savedInto(tb, d, upTo), ...coveredBySafetyNet(tb, d, upTo)];

/**
 * What saving toward a goal or the safety net kept in this balance put into it since its last check, up to a day (`upTo`)
 * when one is given. Only money paid in cash or by card: "other" doesn't say it came from anywhere, so it may never have
 * left this balance. A correction has no amount.
 */
function savedInto(tb: Balance, d: LocalFinancials, upTo?: string): CameIn[] {
  const goals = new Set((d.goals ?? []).filter((g) => g.keptIn === tb.id).map((g) => g.id));
  const safetyNet = d.safetyNetKeptIn === tb.id;
  if (goals.size === 0 && !safetyNet) return [];
  const out: CameIn[] = [];
  for (const t of countedTransactions(d.transactions ?? [])) {
    if (t.bucket !== "SAVINGS" || !(t.amount > 0) || (t.paymentMethod !== "cash" && t.paymentMethod !== "card")) continue;
    if ((upTo !== undefined && t.date > upTo) || !isAfterBalanceBaseline(t, tb)) continue;
    if (t.goalId != null && goals.has(t.goalId)) out.push({ amount: t.amount, currency: t.currency, day: t.date });
    else if (safetyNet && (t.efAmount ?? 0) > 0) out.push(safetyNetShare(t, t.amount, d));
  }
  return out;
}

/**
 * What the safety net covered of the payments made from this balance (docs/plans/safety-net-spent-once.md). Kept outside the
 * balances net worth counts, its money came to this balance and left with the payment, so the payment lowers the safety net
 * alone. Kept in a counted balance, the safety net has no figure of its own and the balance that paid goes down. Nothing
 * until it's said where it's kept.
 */
function coveredBySafetyNet(tb: Balance, d: LocalFinancials, upTo?: string): CameIn[] {
  const keptIn = d.safetyNetKeptIn;
  if (!keptInSaid(d, keptIn) || keptIn === tb.id || keptAccount(d, keptIn)) return [];
  return countedTransactions(d.transactions ?? [])
    .filter((t) => (t.efAmount ?? 0) < 0 && paidOut(t) > 0 && (upTo === undefined || t.date <= upTo) && movesTrackedBalance(t, tb, d.trackedBalances))
    .map((t) => safetyNetShare(t, paidOut(t), d));
}

/** What an entry took out of the balance it's on, in its own currency: a transfer out is stored below zero. */
const paidOut = (t: CountedTransaction): number => (t.bucket === "INCOME" || t.bucket === "TRANSFER" ? -t.amount : t.amount);

/** The safety net's part of an entry: the entry as it was paid when that's all of it, else its dollars. Never more than was paid from it. */
function safetyNetShare(t: StoredTransaction, amount: number, d: LocalFinancials): CameIn {
  const whole = roundMoney(toUSDOn(d, amount, t.currency, t.date) ?? 0), share = Math.abs(t.efAmount!);
  const all = Math.abs(whole - share) < 0.01 || (t.efAmount! < 0 && share > whole);
  return all ? { amount, currency: t.currency, day: t.date } : { amount: share, currency: "USD", day: t.date };
}

/** Every sentence and choice this adds. Drafts for the owner's word. */
export const KEPT_IN = {
  get label() { return t("Kept in"); },
  get safetyNetLabel() { return t("Safety net kept in"); },
  get unsaid() { return t("Not said yet"); },
  get apart() { return t("Not in a tracked balance"); },
  get help() { return t("If this money sits in a balance you track, pick it. Net worth then counts it once, there."); },
  get safetyNetApart() { return t("Money spent from it doesn't lower the cash or card you pay with: it comes off your safety net alone."); },
  twice: (names: string[]) => t("{names}: if this money sits in a balance you track, it's counted twice. Say where it's kept.", { names: listed(names) }),
  includes: (items: string[]) => t("Includes {items}", { items: listed(items) }),
  short: (name: string, holds: string, kept: string) => t("{name} holds {holds}, less than the {kept} kept in it. Net worth goes by what it holds. Worth a check in Balance Check.", { name, holds, kept }),
};
