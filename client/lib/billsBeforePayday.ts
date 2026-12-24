// Bills before payday (owner, 23 Dec 2026: "All three", fix 1 of the ESSA deep dive; plan
// docs/plans/bills-before-payday.md). Every recurring bill still to pay before the next payday, for the Payday plan and
// Can I afford it. Renewing soon's rows stop 7 days ahead and give each bill once, so a bill due 8 to 30 days before
// payday was left out of both. Reads only.
import {
  nextConfirmTarget, nextOccurrence, recurringAmountDue, recurringPaidSoFar, isCycleConfirmed, dayAfter, roundMoney,
  type Currency, type LocalFinancials, type StoredRecurring,
} from "./localData";
import type { CalendarDay } from "./calendarDay";
import { loggedEntryFor } from "./alreadyLogged";

export interface BillBeforePayday {
  id: string;
  name: string;
  amount: number;
  currency: Currency;
  /** YYYY-MM-DD, the day it's due (an overdue bill keeps its first unpaid day). */
  dueDate: string;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
/** Safety cap on the walk: a weekly bill over a long cycle is a handful of rows, never this many. */
const MAX_PER_BILL = 60;

/**
 * Each bill's payments due from today up to the day before `endISO` (the next payday), soonest first.
 *
 * - An overdue bill counts once, at its first unpaid day, as Renewing soon shows it (unchanged).
 * - Then every later date of that bill before payday, each one not already confirmed.
 * - A bill with a total cap stops once the cap is paid, the last payment only what is left.
 * - A bill with a missing amount, or one that's finished, gives nothing.
 * - A date already paid and logged by hand (the due reminder's "Already logged" entry, lib/alreadyLogged.ts) is left
 *   out: that entry is already in this cycle's spending. Each entry covers one date at most
 *   (docs/plans/hand-logged-bills.md).
 */
export function billsBeforePayday(data: LocalFinancials, today: CalendarDay, endISO: string): BillBeforePayday[] {
  const out: BillBeforePayday[] = [];
  const usedByHand = new Set<string>();
  for (const r of data.recurring ?? []) {
    const target = nextConfirmTarget(r, data.transactions, data, today);
    if (!target) continue;
    const first = recurringAmountDue(r, data.transactions, data);
    if (first === null || !(first > 0)) continue;
    const row = (amount: number, d: Date): BillBeforePayday => ({ id: r.id, name: r.name, amount, currency: r.currency, dueDate: iso(d) });
    /** True when an entry logged by hand, not yet used for another date, already pays this one. */
    const loggedByHand = (d: Date): boolean => {
      const t = loggedEntryFor(r, iso(d), data.transactions ?? []);
      if (!t || usedByHand.has(t.id)) return false;
      usedByHand.add(t.id);
      return true;
    };

    const capped = r.totalAmount != null && r.totalAmount > 0;
    let left = capped ? roundMoney(r.totalAmount! - recurringPaidSoFar(r, data.transactions, data)) : Infinity;
    const seen = new Set<string>();
    const take = (d: Date): boolean => {
      const day = iso(d);
      if (day >= endISO) return false;
      if (seen.has(day)) return true;
      seen.add(day);
      const amount = capped ? Math.min(r.amount!, left) : r.amount!;
      if (!(amount > 0)) return false;
      out.push(row(roundMoney(amount), d));
      left = roundMoney(left - amount);
      return left > 0;
    };

    // The first row is what Renewing soon shows: the first overdue day, or the next one not yet confirmed.
    if (iso(target.dueDate) >= endISO) continue;
    seen.add(iso(target.dueDate));
    if (!loggedByHand(target.dueDate)) out.push(row(roundMoney(first), target.dueDate));
    if (capped) left = roundMoney(left - first);
    if (capped && !(left > 0)) continue;

    // Then every later date before payday. An overdue bill's walk starts today; an upcoming one's, the day after it.
    const uncapped: StoredRecurring = capped ? { ...r, totalAmount: null } : r;
    let next = nextOccurrence(uncapped, target.overdueCount > 0 ? today : dayAfter(target.dueDate));
    for (let i = 0; next && i < MAX_PER_BILL; i++) {
      if (!isCycleConfirmed(r, next, data.transactions) && !loggedByHand(next) && !take(next)) break;
      if (iso(next) >= endISO) break;
      next = nextOccurrence(uncapped, dayAfter(next));
    }
  }
  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name));
}
