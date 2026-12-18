// A recurring payment with a total cap whose total isn't a whole number of payments: $1,000 at $300 a month from
// 5 Jan 2027 is 300, 300, 300, then 100 on 5 Apr. The schedule has four due dates, matching "4 left, ends 5 Apr",
// and the last one is asked for and logged as the $100 still owed, not another $300.
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  dueCycles, nextOccurrence, remainingInstallments, nextConfirmTarget, recurringAmountDue, buildRecurringConfirmLog,
  recurringPaidSoFar, DEFAULT_DATA, type LocalFinancials, type StoredRecurring, type StoredTransaction,
} from "./localData";
import { computeDashboard } from "./computeDashboard";
import { storedDay } from "./calendarDay";

const BILL: StoredRecurring = {
  id: "r1", name: "Course", emoji: "C", amount: 300, currency: "USD", frequency: "monthly", bucket: "NEEDS",
  startDate: "2027-01-05", endDate: null, totalAmount: 1000, createdAt: "2027-01-01T00:00:00.000Z",
};
const paid = (id: string, amount: number, day: string) =>
  ({ id, amount, currency: "USD", bucket: "NEEDS", description: "Course", date: day, cycleDate: day, recurringId: "r1" }) as StoredTransaction;
const data = (transactions: StoredTransaction[], r: StoredRecurring = BILL) =>
  ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, recurring: [r], transactions }) as LocalFinancials;
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const THREE_PAID = [paid("p1", 300, "2027-01-05"), paid("p2", 300, "2027-02-05"), paid("p3", 300, "2027-03-05")];

describe("a capped bill's last, smaller payment", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("is on the schedule: four due dates, the last on 5 Apr", () => {
    expect(dueCycles(BILL, storedDay("2027-01-01"), storedDay("2027-12-31")).map(iso))
      .toEqual(["2027-01-05", "2027-02-05", "2027-03-05", "2027-04-05"]);
    expect(iso(nextOccurrence(BILL, storedDay("2027-03-06")))).toBe("2027-04-05");
    expect(nextOccurrence(BILL, storedDay("2027-04-06"))).toBeNull();
  });

  it("agrees with the count shown: 4 left, ends 5 Apr", () => {
    const d = data([]);
    const left = remainingInstallments(BILL, d.transactions, d, storedDay("2027-01-01"));
    expect(left?.count).toBe(4);
    expect(iso(left?.endsOn)).toBe("2027-04-05");
  });

  it("is asked for as the $100 still owed, and logged as $100", () => {
    const d = data(THREE_PAID);
    const target = nextConfirmTarget(BILL, d.transactions, d, storedDay("2027-04-02"));
    expect(iso(target?.dueDate)).toBe("2027-04-05");
    expect(recurringAmountDue(BILL, d.transactions, d)).toBe(100);
    const log = buildRecurringConfirmLog(BILL, 89_500, target!.dueDate, target!.dueDate, recurringAmountDue(BILL, d.transactions, d)!);
    expect(log?.tx.amount).toBe(100);
    const after = data([...THREE_PAID, log!.tx]);
    expect(recurringPaidSoFar(BILL, after.transactions, after)).toBe(1000);
    expect(nextConfirmTarget(BILL, after.transactions, after, storedDay("2027-04-06"))).toBeNull();
  });

  it("shows $100 in the due-soon list on Home", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 3, 2, 12));
    const dash = computeDashboard(data(THREE_PAID));
    expect(dash.upcomingRenewals.map((r) => [r.name, r.amount, r.dueDate])).toEqual([["Course", 100, "2027-04-05"]]);
  });

  it("a full payment is asked for while at least one full payment is still owed", () => {
    const d = data([paid("p1", 300, "2027-01-05")]);
    expect(recurringAmountDue(BILL, d.transactions, d)).toBe(300);
  });

  it("a total that is a whole number of payments keeps exactly that many", () => {
    const even = { ...BILL, totalAmount: 900 };
    expect(dueCycles(even, storedDay("2027-01-01"), storedDay("2027-12-31")).map(iso))
      .toEqual(["2027-01-05", "2027-02-05", "2027-03-05"]);
  });

  it("a bill with no total is unchanged: always its full amount", () => {
    const open = { ...BILL, totalAmount: null };
    const d = data(THREE_PAID, open);
    expect(recurringAmountDue(open, d.transactions, d)).toBe(300);
    expect(dueCycles(open, storedDay("2027-01-01"), storedDay("2027-06-30"))).toHaveLength(6);
  });
});
