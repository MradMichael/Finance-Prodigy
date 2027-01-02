// Bills before payday (owner, 23 Dec 2026: "All three", fix 1 of the ESSA deep dive; plan
// docs/plans/bills-before-payday.md). Every recurring bill still to pay before the next payday, for the Payday plan and
// Can I afford it. Renewing soon's rows stop 7 days ahead and give each bill once, so a bill due 8 to 30 days before
// payday was left out of both. Reads only.
import {
  nextConfirmTarget, nextOccurrence, overdueCycles, recurringPaidSoFar, isCycleConfirmed, dayAfter, roundMoney, makeToUSDLive, paydayOf,
  type Currency, type LocalFinancials, type StoredRecurring,
} from "./localData";
import { calendarDayOf, type CalendarDay } from "./calendarDay";
import { currentCycleKey, cycleBounds } from "./period";
import { loggedEntryFor } from "./alreadyLogged";
import { tn } from "./words";

export interface BillBeforePayday {
  id: string;
  name: string;
  amount: number;
  currency: Currency;
  /** YYYY-MM-DD, the day it's due. */
  dueDate: string;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
/** Safety cap on the walk from today: a weekly bill over a long cycle is a handful of rows, never this many. */
const MAX_PER_BILL = 60;

/**
 * Each bill's payments still to pay before `endISO` (the next payday), soonest first: its unpaid days so far
 * (docs/plans/every-unpaid-date.md), then its dates from today up to the day before payday that aren't confirmed.
 *
 * - A bill with a total cap stops once the cap is paid, the last payment only what is left.
 * - A bill with a missing amount, or one that's finished, gives nothing.
 * - A date already paid and logged by hand (the due reminder's "Already logged" entry, lib/alreadyLogged.ts) is left
 *   out: that entry is already in its cycle's spending. Each entry covers one date at most
 *   (docs/plans/hand-logged-bills.md).
 */
export function billsBeforePayday(data: LocalFinancials, today: CalendarDay, endISO: string): BillBeforePayday[] {
  const out: BillBeforePayday[] = [];
  const usedByHand = new Set<string>();
  for (const r of data.recurring ?? []) {
    if (!nextConfirmTarget(r, data.transactions, data, today) || !(r.amount! > 0)) continue;
    /** True when an entry logged by hand, not yet used for another date, already pays this one. */
    const loggedByHand = (d: Date): boolean => {
      const t = loggedEntryFor(r, iso(d), data.transactions ?? []);
      if (!t || usedByHand.has(t.id)) return false;
      usedByHand.add(t.id);
      return true;
    };

    const capped = r.totalAmount != null && r.totalAmount > 0;
    let left = capped ? roundMoney(r.totalAmount! - recurringPaidSoFar(r, data.transactions, data)) : Infinity;
    for (const d of unpaidDates(r, data, today, endISO)) {
      if (!(left > 0)) break;
      const amount = roundMoney(Math.min(r.amount!, left));
      if (!loggedByHand(d)) out.push({ id: r.id, name: r.name, amount, currency: r.currency, dueDate: iso(d) });
      left = roundMoney(left - amount);
    }
  }
  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name));
}

/** A bill's days not confirmed, oldest first: the overdue ones, then those from today up to the day before `endISO`. */
function unpaidDates(r: StoredRecurring, data: LocalFinancials, today: CalendarDay, endISO: string): Date[] {
  const dates = overdueCycles(r, data.transactions, today);
  const uncapped: StoredRecurring = r.totalAmount != null ? { ...r, totalAmount: null } : r;
  let next = nextOccurrence(uncapped, today);
  for (let i = 0; next && iso(next) < endISO && i < MAX_PER_BILL; i++) {
    if (!isCycleConfirmed(r, next, data.transactions)) dates.push(next);
    next = nextOccurrence(uncapped, dayAfter(next));
  }
  return dates;
}

export interface BillThisCycle extends BillBeforePayday {
  bucket: StoredRecurring["bucket"];
  amountUSD: number;
  overdue: boolean;
  /** Due before this cycle began, and still not paid. */
  earlier: boolean;
}

const localISO = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The payments still to pay in `now`'s cycle, overdue ones included, each with its bucket and in dollars at today's rate. */
export function billsThisCycle(data: LocalFinancials, now: Date): BillThisCycle[] {
  const payday = paydayOf(data);
  const today = calendarDayOf(now);
  const toUSD = makeToUSDLive(data);
  const buckets = new Map((data.recurring ?? []).map((r) => [r.id, r.bucket]));
  const { start, end } = cycleBounds(currentCycleKey(now, payday), payday);
  const startISO = localISO(start);
  return billsBeforePayday(data, today, localISO(end)).map((b) => ({
    ...b, bucket: buckets.get(b.id)!, amountUSD: toUSD(b.amount, b.currency), overdue: b.dueDate < today, earlier: b.dueDate < startISO,
  }));
}

/** What the screens add when two or more of the payments counted are overdue. A draft for the owner's word. */
export function overdueBillsNote(overdue: number): string | null {
  return overdue > 1 ? tn(overdue, "{n} of these payments is overdue. Paid it already? Confirm it in Recurring and it comes off.", "{n} of these payments are overdue. Paid one already? Confirm it in Recurring and it comes off.") : null;
}
