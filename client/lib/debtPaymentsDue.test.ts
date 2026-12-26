// Minimum debt payments still due this cycle (docs/plans/debt-minimums-due.md).
import { describe, it, expect } from "vitest";
import { debtPaymentsDue } from "./debtPaymentsDue";
import { DEFAULT_DATA, buildDebtPaymentTx, type LocalFinancials, type StoredDebt, type StoredRecurring, type StoredTransaction } from "./localData";

const NOW = new Date(2026, 11, 10, 12, 0); // payday the 1st: the cycle is December
const debt = (o: Partial<StoredDebt> = {}): StoredDebt =>
  ({ id: "d1", name: "Car loan", balance: 5000, openingBalance: 5000, apr: 8, minPayment: 200, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z", ...o });
const data = (debts: StoredDebt[], transactions: StoredTransaction[] = [], o: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 2000, lbpRate: 100_000, debts, transactions, ...o }) as LocalFinancials;
const paid = (d: StoredDebt, amount: number, date: string, bucket: "NEEDS" | "WANTS" | "SAVINGS" = "NEEDS") => buildDebtPaymentTx(d, amount, bucket, 100_000, { date });
const typed = (o: Partial<StoredTransaction>) =>
  ({ id: "t1", amount: 200, currency: "USD", bucket: "NEEDS", description: "Car loan", date: "2026-12-05", paymentMethod: "cash", createdAt: "2026-12-05T10:00:00.000Z", ...o }) as StoredTransaction;
const due = (d: LocalFinancials) => debtPaymentsDue(d, NOW).map((x) => `${x.name} ${x.amountUSD}`);

describe("the minimum still due on each debt this cycle", () => {
  it("is the minimum when nothing has been paid", () => {
    expect(due(data([debt(), debt({ id: "d2", name: "Card", minPayment: 35.5 })]))).toEqual(["Car loan 200", "Card 35.5"]);
  });

  it("goes down by what was paid this cycle, whatever the payment's type", () => {
    expect(due(data([debt()], [paid(debt(), 50, "2026-12-03"), paid(debt(), 30, "2026-12-04", "SAVINGS")]))).toEqual(["Car loan 120"]);
  });

  it("is gone once the minimum, or more, is paid", () => {
    expect(due(data([debt()], [paid(debt(), 200, "2026-12-03")]))).toEqual([]);
    expect(due(data([debt()], [paid(debt(), 450, "2026-12-03")]))).toEqual([]);
  });

  it("isn't touched by last cycle's payment, a deleted one, or one on another debt", () => {
    const deleted = { ...paid(debt(), 200, "2026-12-03"), deletedAt: "2026-12-04T00:00:00.000Z" };
    expect(due(data([debt()], [paid(debt(), 200, "2026-11-30"), deleted, paid(debt({ id: "d2" }), 200, "2026-12-03")]))).toEqual(["Car loan 200"]);
  });

  it("follows the pay cycle, not the calendar month", () => {
    const d = data([debt()], [paid(debt(), 200, "2026-11-28")], { cycleStartDay: 26 });
    expect(due(d)).toEqual([]); // 26 November to 25 December
  });

  it("is never more than what's owed, and nothing once it's paid off", () => {
    expect(due(data([debt({ openingBalance: 120 })]))).toEqual(["Car loan 120"]);
    expect(due(data([debt({ openingBalance: 0 })]))).toEqual([]);
  });

  it("gives nothing for a debt with no minimum, or with its minimum or balance missing", () => {
    expect(due(data([debt({ minPayment: 0 }), debt({ id: "d2", minPayment: null }), debt({ id: "d3", openingBalance: null })]))).toEqual([]);
  });

  it("reads a lira debt in dollars at today's rate, a payment in dollars counted against it", () => {
    const lira = debt({ currency: "LBP", openingBalance: 90_000_000, minPayment: 9_000_000 });
    expect(due(data([lira]))).toEqual(["Car loan 90"]);
    expect(due(data([lira], [typed({ debtId: "d1", amount: 40 })]))).toEqual(["Car loan 50"]);
  });
});

describe("counted once", () => {
  it("a payment typed by hand under the debt's name counts, though it isn't linked", () => {
    expect(due(data([debt()], [typed({ description: "  car  LOAN " })]))).toEqual([]);
    expect(due(data([debt()], [typed({ description: "Car wash" })]))).toEqual(["Car loan 200"]);
  });

  it("a transfer linked to the debt isn't spending, so the minimum stays", () => {
    expect(due(data([debt()], [typed({ bucket: "TRANSFER", debtId: "d1" })]))).toEqual(["Car loan 200"]);
  });

  it("a debt that's also a recurring bill with its name is left to the bill, unless that bill has ended", () => {
    const bill = (o: Partial<StoredRecurring> = {}) =>
      ({ id: "r1", name: "car loan", emoji: "C", amount: 200, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: "2026-01-15", endDate: null, totalAmount: null, createdAt: "2026-01-01T00:00:00.000Z", ...o }) as StoredRecurring;
    expect(due(data([debt()], [], { recurring: [bill()] }))).toEqual([]);
    expect(due(data([debt()], [], { recurring: [bill({ endDate: "2026-10-31" })] }))).toEqual(["Car loan 200"]);
    expect(due(data([debt()], [], { recurring: [bill({ name: "Rent" })] }))).toEqual(["Car loan 200"]);
  });
});
