// The debt plan's extra payment is a steady monthly figure: 30% of the budget's monthly saving room (salary times
// the savings share). What has been spent so far this period doesn't move it, so the debt-free date holds still
// from one day to the next.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeDashboard } from "./computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "./localData";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const spend = (id: string, date: string, amount: number): StoredTransaction =>
  ({ id, date, amount, currency: "USD", bucket: "NEEDS", description: `Needs ${id}` }) as StoredTransaction;
const data = (transactions: StoredTransaction[]) => ({
  ...DEFAULT_DATA,
  income: 1000,
  budgetRule: "50-30-20",
  debts: [{ id: "d1", name: "Card", openingBalance: 2000, apr: 0, minPayment: 40, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z" }],
  transactions,
}) as LocalFinancials;

describe("the debt plan's extra payment", () => {
  it("is 30% of the monthly saving room: $1,000 at 20% saving gives $60 extra, so $100 a month in all", () => {
    vi.setSystemTime(new Date(2027, 2, 1));
    const plan = computeDashboard(data([])).debt.plan!;
    expect(plan.monthlyCommitment).toBe(100);
    expect(plan.months).toBe(20);
  });

  it("doesn't move as the period's money is spent", () => {
    vi.setSystemTime(new Date(2027, 2, 1));
    const dayOne = computeDashboard(data([])).debt.plan!;
    vi.setSystemTime(new Date(2027, 2, 25));
    const afterSpending = computeDashboard(data([spend("t1", "2027-03-05", 600), spend("t2", "2027-03-20", 300)])).debt.plan!;
    expect(afterSpending.monthlyCommitment).toBe(dayOne.monthlyCommitment);
    expect(afterSpending.months).toBe(dayOne.months);
  });
});
