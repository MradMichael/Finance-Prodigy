// A change by hand that moves a closed cycle's totals is saved as usual, and Home says so
// (docs/plans/hand-changes-closed-cycle.md). The sentence is a draft for the owner's word.
import { closeInForceOn, isCounted, type LocalFinancials, type PeriodClose, type StoredTransaction } from "./localData";
import { spendingEffect } from "./spending";

/** What an entry adds to its cycle's totals (income, Needs, Wants and Savings), as text to compare; null when it's in none. */
function inTotals(t: StoredTransaction | undefined): string | null {
  if (!t || t.deletedAt != null || t.purgedAt != null || !isCounted(t) || t.amount === 0) return null;
  const effect = spendingEffect(t);
  if (!effect && t.bucket !== "INCOME") return null;
  return JSON.stringify([t.date, t.amount, t.currency ?? "USD", effect?.bucket ?? "INCOME", effect?.sign ?? 1]);
}

/**
 * The closes in force whose cycle's totals differ between the two copies, the earliest cycle first.
 *
 * Left out: a statement's new rows, which the import's review has already named, and a change that closes or reopens a
 * cycle, which says what it does itself.
 */
export function closedCyclesChanged(before: LocalFinancials, after: LocalFinancials): PeriodClose[] {
  const closes = after.periodCloses;
  if (before.transactions === after.transactions || before.periodCloses !== closes) return [];
  if (!(closes ?? []).some((c) => !c.reopenedAt)) return [];
  const old = new Map((before.transactions ?? []).map((t) => [t.id, t]));
  const hit = new Set<PeriodClose>();
  const compare = (was: StoredTransaction | undefined, is: StoredTransaction | undefined) => {
    if (was === is) return;
    const a = inTotals(was), b = inTotals(is);
    if (a === b) return;
    for (const t of [a === null ? undefined : was, b === null ? undefined : is]) {
      const c = t && closeInForceOn(closes, t.date);
      if (c) hit.add(c);
    }
  };
  for (const t of after.transactions ?? []) {
    const was = old.get(t.id);
    old.delete(t.id);
    if (!was && t.statementImportId) continue;
    compare(was, t);
  }
  for (const gone of old.values()) compare(gone, undefined);
  return [...hit].sort((a, b) => a.rangeStart.localeCompare(b.rangeStart));
}

export const CLOSED_TOTALS_SENTENCE = (cycles: readonly string[]): string => {
  const named = cycles.length > 1 ? `${cycles.slice(0, -1).join(", ")} and ${cycles[cycles.length - 1]}` : cycles[0];
  return `That changed the totals of ${named}, ${cycles.length > 1 ? "cycles" : "a cycle"} you've closed.`;
};
