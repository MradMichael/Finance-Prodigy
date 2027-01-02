// TODO 152, PR B2 (owner, 2026-12-02: E0 to E3). An entry whose amount is missing is left out of every figure (PR B, M6). B2
// names it under each figure that reads a debt's balance or the safety net, in these words, so no screen names it differently.
// PR B3a (owner, 2026-12-03): and under the other figures it's left out of: a goal's saved figure, a tracked balance's
// expected one, a period's figures (M1), a trip, a currency's foreign cash, and the holdings that add goals and balances.
// Its own module: it reads localData's helpers, and localData reads ./missing (no cycle).
import { isMissing } from "./amount";
import {
  categoryLabel, fmtDate, goalRowsLeftOut, movesTrackedBalance, isCounted,
  type CustomCategory, type LocalFinancials, type StoredTransaction, type TrackedBalance,
} from "./localData";
import { goalSavedMissing } from "./missing";
import { listed } from "./phrases";
import { t } from "./words";
import { isInCycle, type CycleKey } from "./period";
import { tripActual, type StoredTrip } from "./trips";
import type { Payday } from "./period";

type Ledger = Pick<LocalFinancials, "transactions" | "customCategories">;
type Named = Pick<StoredTransaction, "description" | "category" | "date">;

/** A live entry whose amount is missing: left out of every figure (PR B, M6). A deleted one is in none anyway. */
export const entriesLeftOut = (d: Ledger): StoredTransaction[] => (d.transactions ?? []).filter((t) => t.deletedAt == null && isMissing(t.amount));

/**
 * E2: whether an entry's safety-net share was set. A share is set from the entry's own amount unless a part was typed, so an
 * entry whose amount is missing almost always has its share missing too: NaN on this device, null once saved as JSON (the
 * server keeps it as text). An entry that never touched the safety net has no share at all: Add leaves it out. The one entry
 * this names wrongly: a share detached in Edit entry (saved as null) on an entry whose amount is missing too.
 */
export const shareWasSet = (t: Pick<StoredTransaction, "efAmount">): boolean => t.efAmount !== undefined;

/** E1: "Gum (01/12/2026)", its day as every full date reads (DD/MM/YYYY, Q26); its category when it has no description. E2: "share unknown". */
export function entryName(entry: Named, customCategories?: CustomCategory[], shareUnknown = false): string {
  const name = entry.description?.trim() || categoryLabel(entry.category, customCategories);
  const date = fmtDate(entry.date);
  return shareUnknown ? t("{name} ({date}, share unknown)", { name, date }) : `${name} (${date})`;
}

/** Entries by name, in the order the ledger holds them. */
const named = (rows: readonly Named[], customCategories?: CustomCategory[]) => rows.map((t) => entryName(t, customCategories));

/** The entries left out of a debt's balance: its live payments whose amount is missing. */
export function debtEntriesLeftOut(debtId: string, d: Ledger): string[] {
  return entriesLeftOut(d).filter((t) => t.debtId === debtId).map((t) => entryName(t, d.customCategories));
}

/** An entry left out of the safety net (a share set), named with "share unknown" when its share isn't a number either. */
export const safetyNetName = (t: StoredTransaction, customCategories?: CustomCategory[]): string =>
  entryName(t, customCategories, isMissing(t.efAmount));

/** The entries left out of the safety net: live, amount missing, a share set (E2). */
export function safetyNetEntriesLeftOut(d: Ledger): string[] {
  return entriesLeftOut(d).filter(shareWasSet).map((t) => safetyNetName(t, d.customCategories));
}

/** E3 (owner's words, 2026-12-02): where a typed figure becomes a correction. One sentence for all; nothing when none. */
export function fixFirstSentence(names: readonly string[]): string {
  if (names.length === 0) return "";
  return names.length === 1
    ? t("Fix the missing amount on {names} first. A figure typed now will be off by that amount once it's fixed.", { names: names[0] })
    : t("Fix the missing amounts on {names} first. A figure typed now will be off by those amounts once they're fixed.", { names: listed(names) });
}

/**
 * The owner's line (2026-12-03): a goal whose saved figure meets its target but isn't achieved, because an entry feeding it
 * is left out, says what to fix in place of "$0.00/mo". One sentence for all, E3's plural for several; nothing when none.
 */
export function goalFixSentence(names: readonly string[]): string {
  if (names.length === 0) return "";
  return names.length === 1
    ? t("Amount missing on {names}. Fix it to confirm this goal.", { names: names[0] })
    : t("Amounts missing on {names}. Fix them to confirm this goal.", { names: listed(names) });
}

/** B3a: the entries left out of a goal's saved figure: its live entries whose amount is missing; up to a day when one is given. */
export function goalEntriesLeftOut(goalId: string, d: Ledger, asOf?: string): string[] {
  return named(goalRowsLeftOut(d.transactions ?? [], goalId).filter((t) => asOf === undefined || t.date <= asOf), d.customCategories);
}

/**
 * B3a: the entries left out of a tracked balance's expected figure: the ones that move it (its own rule, movesTrackedBalance),
 * up to a day when one is given (a late close's figure is as of its cycle's end, trackedBalanceExpectedAsOf).
 */
export function walletEntriesLeftOut(
  tb: Pick<TrackedBalance, "id" | "paymentMethod" | "cardId" | "startingDate" | "startingAt" | "startingImportId" | "currency">,
  d: Ledger & Partial<Pick<LocalFinancials, "trackedBalances">>, through?: string,
): string[] {
  return named(entriesLeftOut(d).filter((t) => movesTrackedBalance(t, tb, d.trackedBalances) && (through === undefined || t.date <= through)), d.customCategories);
}

/** M1: the entries left out of a period's figures: any type, dated in one of the periods given (a month; a chart's range). */
export function cyclesEntriesLeftOut(d: Ledger, keys: readonly CycleKey[], startDay: Payday): string[] {
  return named(entriesLeftOut(d).filter((t) => keys.some((k) => isInCycle(t.date, k, startDay))), d.customCategories);
}

/** A list a screen has already scoped (Transactions' filter, Categories' scope): those in it whose amount is missing. */
export function leftOutAmong(rows: readonly StoredTransaction[], customCategories?: CustomCategory[]): string[] {
  return named(rows.filter((t) => t.deletedAt == null && !isCounted(t)), customCategories);
}

/** A trip's Spent: its entries (the ones its figure lists) and its foreign-cash spends whose amount is missing. */
export function tripEntriesLeftOut(d: LocalFinancials, trip: StoredTrip): string[] {
  const rows = tripActual(d, trip).rows.filter((t) => !isCounted(t));
  const spends = (d.foreignEntries ?? []).filter((e) => e.kind === "spend" && e.tripId === trip.id && isMissing(e.amount));
  return [...named(rows, d.customCategories), ...named(spends, d.customCategories)];
}

/** A currency's foreign cash: its entries whose amount is missing (the sheet's balance doesn't move for them). */
export function foreignEntriesLeftOut(d: Pick<LocalFinancials, "foreignEntries" | "customCategories">, code: string): string[] {
  return named((d.foreignEntries ?? []).filter((e) => e.code === code && isMissing(e.amount)), d.customCategories);
}

/**
 * The entries left out of the goals' saved figures and the tracked balances' expected ones, each named once: what Currency's
 * holdings and net worth add. Not a goal's or a balance's whose own figure is missing: that one is named itself (PR B).
 */
export function holdingsEntriesLeftOut(d: Pick<LocalFinancials, "transactions" | "customCategories" | "goals" | "trackedBalances">): string[] {
  const goals = new Set((d.goals ?? []).filter((g) => !goalSavedMissing(g)).map((g) => g.id));
  const balances = (d.trackedBalances ?? []).filter((b) => !isMissing(b.startingBalance));
  const rows = entriesLeftOut(d).filter((t) => (t.goalId != null && goals.has(t.goalId)) || balances.some((b) => movesTrackedBalance(t, b, d.trackedBalances)));
  return named(rows, d.customCategories);
}
