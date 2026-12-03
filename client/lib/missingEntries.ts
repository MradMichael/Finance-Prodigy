// TODO 152, PR B2 (owner, 2026-12-02: E0 to E3). An entry whose amount is missing is left out of every figure (PR B, M6). B2
// names it under each figure that reads a debt's balance or the safety net, in these words, so no screen names it differently.
// Its own module: it reads localData's helpers, and localData reads ./missing (no cycle).
import { isMissing } from "./amount";
import { categoryLabel, fmtDate, type CustomCategory, type LocalFinancials, type StoredTransaction } from "./localData";
import { joinNames } from "./missing";

type Ledger = Pick<LocalFinancials, "transactions" | "customCategories">;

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
export function entryName(t: Pick<StoredTransaction, "description" | "category" | "date">, customCategories?: CustomCategory[], shareUnknown = false): string {
  const what = t.description?.trim() || categoryLabel(t.category, customCategories);
  return `${what} (${fmtDate(t.date)}${shareUnknown ? ", share unknown" : ""})`;
}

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
    ? `Fix the missing amount on ${names[0]} first. A figure typed now will be off by that amount once it's fixed.`
    : `Fix the missing amounts on ${joinNames(names)} first. A figure typed now will be off by those amounts once they're fixed.`;
}
