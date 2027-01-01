// A change by hand that moves a closed cycle's totals is saved as usual, and Home says so
// (docs/plans/hand-changes-closed-cycle.md). The sentence is a draft for the owner's word.
import { closeInForceOn, historizedRecurringContribution, isCounted, parseLocalDate, paydayOf, type LocalFinancials, type PeriodClose, type StoredRecurring, type StoredTransaction } from "./localData";
import { historizedRecurAsOf } from "./computeDashboard";
import { spendingEffect } from "./spending";
import { listed } from "./phrases";
import { tn } from "./words";

/** What an entry adds to its cycle's totals (income, Needs, Wants and Savings), as text to compare; null when it's in none. */
function inTotals(t: StoredTransaction | undefined): string | null {
  if (!t || t.deletedAt != null || t.purgedAt != null || !isCounted(t) || t.amount === 0) return null;
  const effect = spendingEffect(t);
  if (!effect && t.bucket !== "INCOME") return null;
  return JSON.stringify([t.date, t.amount, t.currency ?? "USD", effect?.bucket ?? "INCOME", effect?.sign ?? 1]);
}

/**
 * What each recurring bill adds by itself to a closed cycle's totals, as text to compare. Only a bill from before payments
 * were confirmed one by one adds anything, to its cycles before then, from its own amount.
 */
function billsInTotals(d: LocalFinancials, c: PeriodClose): string {
  const start = parseLocalDate(c.rangeStart), last = parseLocalDate(c.rangeEnd);
  const end = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
  const part = (r: StoredRecurring) => historizedRecurringContribution(r, c.cycleKey, historizedRecurAsOf(r, start, end), paydayOf(d));
  return JSON.stringify((d.recurring ?? []).map((r) => [r.id, part(r), r.currency ?? "USD", r.bucket] as const)
    .filter(([, amount]) => amount !== 0).sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * The closes in force whose cycle's totals differ between the two copies, the earliest cycle first.
 *
 * Left out: a statement's new rows, which the import's review has already named, and a change that closes or reopens a
 * cycle, which says what it does itself.
 */
export function closedCyclesChanged(before: LocalFinancials, after: LocalFinancials): PeriodClose[] {
  const closes = after.periodCloses;
  const sameBills = before.recurring === after.recurring;
  if ((before.transactions === after.transactions && sameBills) || before.periodCloses !== closes) return [];
  const inForce = (closes ?? []).filter((c) => !c.reopenedAt);
  if (inForce.length === 0) return [];
  const old = new Map((before.transactions ?? []).map((t) => [t.id, t]));
  const hit = new Set<PeriodClose>(sameBills ? [] : inForce.filter((c) => billsInTotals(before, c) !== billsInTotals(after, c)));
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

export const CLOSED_TOTALS_SENTENCE = (cycles: readonly string[]): string =>
  tn(cycles.length, "That changed the totals of {cycles}, a cycle you've closed.", "That changed the totals of {cycles}, cycles you've closed.", { cycles: listed(cycles) });
