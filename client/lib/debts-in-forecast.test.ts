// The budget warning counts a debt's minimum still due (docs/plans/debts-in-forecast.md).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeDashboard } from "./computeDashboard";
import { DEFAULT_DATA, buildDebtPaymentTx, type LocalFinancials, type StoredDebt, type StoredRecurring, type StoredTransaction } from "./localData";

let n = 0;
const tx = (o: Partial<StoredTransaction>): StoredTransaction =>
  ({ id: `d${n++}`, amount: 250, currency: "USD", bucket: "NEEDS", description: "Groceries", category: "groceries", date: "2026-12-06", paymentMethod: "cash", createdAt: "2026-12-06T10:00:00.000Z", ...o }) as StoredTransaction;
const loan = (o: Partial<StoredDebt> = {}): StoredDebt =>
  ({ id: "d1", name: "Car loan", balance: 5000, openingBalance: 5000, apr: 8, minPayment: 300, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z", ...o });
const rent = { id: "r1", name: "Rent", amount: 200, currency: "USD", bucket: "NEEDS", frequency: "monthly", startDate: "2026-12-28", createdAt: "2026-12-01T00:00:00.000Z" } as StoredRecurring;
/** $2,000 of income: $1,000 for Needs, $600 for Wants. Payday the 1st, December. */
const data = (transactions: StoredTransaction[], debts: StoredDebt[] = [loan()], o: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 2000, budgetRule: "50-30-20", lbpRate: 100_000, transactions, debts, ...o }) as LocalFinancials;
const pace = (d: LocalFinancials, bucket: "NEEDS" | "WANTS" = "NEEDS") => computeDashboard(d).budgetPace.find((p) => p.bucket === bucket)!;
const pay = (amount: number, date: string, bucket: "NEEDS" | "WANTS" | "SAVINGS" | "TRANSFER" = "NEEDS", d = loan()) => buildDebtPaymentTx(d, amount, bucket, 100_000, { date });
const on = (day: number) => vi.setSystemTime(new Date(2026, 11, day, 12));

const groceries = tx({}); // $250 by day 10: $775 over December

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); on(10); });
afterEach(() => vi.useRealTimers());

describe("a minimum still due", () => {
  it("is in the forecast once, and the warning names it", () => {
    const p = pace(data([groceries]));
    expect(p.projectedPct).toBe(108); // 775 + 300 = 1,075
    expect(p.message).toBe("25% of Needs budget spent and you're only 10 days in. At this rate, with $300 of debt payments still due, you'll exceed it by ~$75.");
  });

  it("is named beside the bills still due", () => {
    expect(pace(data([groceries], [loan()], { recurring: [rent] })).message)
      .toBe("25% of Needs budget spent and you're only 10 days in. At this rate, with $200 of bills and $300 of debt payments still due, you'll exceed it by ~$275.");
  });

  it("brings the alert too", () => {
    expect(computeDashboard(data([groceries])).alerts.filter((a) => a.id.startsWith("budget-")).map((a) => a.message)).toEqual(["Needs is on pace to go over budget"]);
  });

  it("before day 10 it warns only when it fills the budget with what's spent", () => {
    on(4);
    const early = tx({ amount: 60, date: "2026-12-02" });
    expect(pace(data([early])).status).toBe("ok");
    expect(pace(data([early], [loan({ minPayment: 950 })])).message).toBe("6% of Needs budget spent, and the $950 of debt payments still due would use up the rest.");
  });

  it("in lira counts at today's rate", () => {
    expect(pace(data([groceries], [loan({ currency: "LBP", openingBalance: 500_000_000, minPayment: 30_000_000 })])).projectedPct).toBe(108);
  });
});

describe("paying it leaves the forecast as it was", () => {
  it("in full, in part, and typed by hand under the debt's name", () => {
    expect(pace(data([groceries, pay(300, "2026-12-03")])).projectedPct).toBe(108);
    expect(pace(data([groceries, pay(100, "2026-12-03")])).projectedPct).toBe(108);
    expect(pace(data([groceries, tx({ description: " car LOAN ", category: "other", amount: 300, date: "2026-12-03" })])).projectedPct).toBe(108);
  });
});

describe("which budget it's in", () => {
  it("the type of its last payment, whichever cycle that was in", () => {
    const d = data([groceries, pay(300, "2026-10-03"), pay(300, "2026-11-03", "WANTS")]);
    const without = data([groceries, pay(300, "2026-10-03"), pay(300, "2026-11-03", "WANTS")], []);
    expect(pace(d).projectedPct).toBe(pace(without).projectedPct);
    expect(pace(d, "WANTS").projectedPct).toBeGreaterThan(pace(without, "WANTS").projectedPct);
  });

  it("neither, when that was a card's bill or logged in Savings", () => {
    for (const bucket of ["TRANSFER", "SAVINGS"] as const) {
      const d = data([groceries, pay(100, "2026-12-03", bucket)]);
      expect(pace(d).projectedPct).toBe(78);
      expect(pace(d, "WANTS").projectedPct).toBe(0);
    }
  });

  it("a deleted payment doesn't say", () => {
    expect(pace(data([groceries, { ...pay(300, "2026-11-03", "WANTS"), deletedAt: "2026-11-04T00:00:00.000Z" }])).projectedPct).toBe(108);
  });

  it("with none yet: Needs, as Pay on a debt offers, and neither for a card, where it doesn't", () => {
    expect(pace(data([groceries])).projectedPct).toBe(108);
    expect(pace(data([groceries], [loan({ name: "Visa card" })])).projectedPct).toBe(78);
  });
});

it("a debt that's also a recurring bill counts once", () => {
  const bill = { ...rent, name: "Car loan", amount: 300 } as StoredRecurring;
  const p = pace(data([groceries], [loan()], { recurring: [bill] }));
  expect(p.projectedPct).toBe(108);
  expect(p.message).toContain("with $300 of bills still due,");
});
