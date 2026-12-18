// The Goals screen's "paid toward goals this period" turned every payment into dollars at today's rate, so a lira
// payment made before a rate change was re-priced: L£900,000 paid on 10 Dec at 90,000 showed as $9 once the rate went
// to 100,000. Each payment now counts at its own day's rate, like every other amount that moved.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { paidTowardGoalsUSD } from "./goalsPaid";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "./localData";

const pay = (id: string, amount: number, currency: "USD" | "LBP", date: string, extra: Partial<StoredTransaction> = {}) =>
  ({ id, amount, currency, bucket: "SAVINGS", category: "goal", description: `Goal: Car`, goalId: "g1", date, createdAt: `${date}T12:00:00.000Z`, paymentMethod: "cash", type: "EXPENSE", ...extra }) as StoredTransaction;
const data = (transactions: StoredTransaction[]) => ({
  ...DEFAULT_DATA, userName: "T", income: 1000, cycleStartDay: 1, lbpRate: 100_000,
  lbpRateLog: [{ from: "2026-11-01", value: 89_500 }, { from: "2026-12-10", value: 90_000 }, { from: "2026-12-14", value: 100_000 }],
  transactions,
}) as LocalFinancials;

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 15, 12)); });
afterEach(() => { vi.useRealTimers(); });

it("a lira goal payment counts at the rate on the day it was paid, not today's", () => {
  expect(paidTowardGoalsUSD(data([pay("a", 900_000, "LBP", "2026-12-10")]), new Date())).toBeCloseTo(10, 6);
});

it("a dollar payment counts as it is, and lira and dollars add up", () => {
  expect(paidTowardGoalsUSD(data([pay("a", 900_000, "LBP", "2026-12-10"), pay("b", 25, "USD", "2026-12-12")]), new Date())).toBeCloseTo(35, 6);
});

it("only goal payments in this period count", () => {
  const d = data([
    pay("old", 50, "USD", "2026-11-28"),
    pay("plain", 40, "USD", "2026-12-05", { goalId: undefined, description: "Savings" }),
    pay("legacy", 20, "USD", "2026-12-06", { goalId: undefined }),
  ]);
  expect(paidTowardGoalsUSD(d, new Date())).toBe(20);
});
