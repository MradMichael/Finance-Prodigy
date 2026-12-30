// "Left per day" takes off what's still to pay (docs/plans/left-per-day-bills.md).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { dailySpend, leftPerDay } from "./dailySpend";
import { computeDashboard } from "./computeDashboard";
import { paydayPlan } from "./paydayPlan";
import { billsThisCycle } from "./billsBeforePayday";
import { debtPaymentsDue } from "./debtPaymentsDue";
import { DEFAULT_DATA, buildDebtPaymentTx, type LocalFinancials, type StoredDebt, type StoredRecurring, type StoredTransaction } from "./localData";
import type { CycleKey } from "./period";

let n = 0;
const tx = (o: Partial<StoredTransaction>): StoredTransaction =>
  ({ id: `l${n++}`, amount: 100, currency: "USD", bucket: "NEEDS", description: "Groceries", category: "groceries", date: "2026-12-06", paymentMethod: "cash", createdAt: "2026-12-06T10:00:00.000Z", ...o }) as StoredTransaction;
const bill = (o: Partial<StoredRecurring> = {}): StoredRecurring =>
  ({ id: "r1", name: "Rent", amount: 600, currency: "USD", bucket: "NEEDS", frequency: "monthly", startDate: "2026-12-28", createdAt: "2026-12-01T00:00:00.000Z", ...o }) as StoredRecurring;
const loan = (o: Partial<StoredDebt> = {}): StoredDebt =>
  ({ id: "d1", name: "Car loan", balance: 5000, openingBalance: 5000, apr: 8, minPayment: 400, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z", ...o });

const NOW = new Date(2026, 11, 10, 12); // 22 days left of December, today included
const DEC = "2026-12" as CycleKey;
/** $2,000 of income: $1,600 for Needs and Wants. */
const data = (transactions: StoredTransaction[], o: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 2000, budgetRule: "50-30-20", lbpRate: 100_000, transactions, ...o }) as LocalFinancials;
const left = (d: LocalFinancials, key = DEC, now = NOW) => leftPerDay(dailySpend(d, key, now), now);

const groceries = tx({});
const rentPaid = tx({ description: "Rent", category: "rent", amount: 600, date: "2026-12-03", recurringId: "r1", cycleDate: "2026-12-28" });

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
afterEach(() => vi.useRealTimers());

describe("bills still due come off", () => {
  it("($1,600 - $100 spent - $600 of rent due) / 22 days", () => {
    expect(left(data([groceries], { recurring: [bill()] }))).toBe(40.91);
  });

  it("paying the bill, early or by card, doesn't move it", () => {
    expect(left(data([groceries, rentPaid], { recurring: [bill()] }))).toBe(40.91);
    expect(left(data([groceries, { ...rentPaid, paymentMethod: "card" }], { recurring: [bill()] }))).toBe(40.91);
  });

  it("a bill logged by hand under its name isn't due as well", () => {
    expect(left(data([groceries, tx({ description: "rent", amount: 600, date: "2026-12-27" })], { recurring: [bill()] }))).toBe(40.91);
  });

  it("a bill paid in the cycle before isn't due, nor in this cycle's spending", () => {
    const d = data([groceries, { ...rentPaid, date: "2026-11-29" }], { recurring: [bill()] });
    expect(left(d)).toBe(68.18); // $1,500 / 22
  });

  it("an overdue month and this month's are two payments", () => {
    const r = dailySpend(data([groceries], { recurring: [bill({ amount: 300, startDate: "2026-11-28" })] }), DEC, NOW);
    expect(r.billsDue).toBe(600);
    expect(r.billsOverdue).toBe(1);
    expect(leftPerDay(r, NOW)).toBe(40.91);
  });

  it("in lira, at today's rate; Wants too", () => {
    expect(left(data([groceries], { recurring: [bill({ currency: "LBP", amount: 60_000_000, bucket: "WANTS" })] }))).toBe(40.91);
  });

  it("a Savings bill stays out: savings aren't in this budget", () => {
    expect(left(data([groceries], { recurring: [bill({ bucket: "SAVINGS" })] }))).toBe(68.18);
  });

  it("one due after payday stays out", () => {
    expect(left(data([groceries], { recurring: [bill({ startDate: "2027-01-02" })] }))).toBe(68.18);
  });
});

describe("debt payments come off", () => {
  const paid = (amount: number, bucket: "NEEDS" | "SAVINGS" | "TRANSFER" = "NEEDS") => buildDebtPaymentTx(loan(), amount, bucket, 100_000, { date: "2026-12-05" });

  it("still due, part paid or paid: ($1,600 - $100 - $400) / 22 each time", () => {
    expect(left(data([groceries], { debts: [loan()] }))).toBe(50);
    expect(left(data([groceries, paid(150)], { debts: [loan()] }))).toBe(50);
    expect(left(data([groceries, paid(400)], { debts: [loan()] }))).toBe(50);
  });

  it("more than the minimum comes off as paid", () => {
    expect(left(data([groceries, paid(620)], { debts: [loan()] }))).toBe(40);
  });

  it("one paid from savings, or as a transfer, isn't this budget's money", () => {
    expect(left(data([groceries, paid(400, "SAVINGS")], { debts: [loan()] }))).toBe(68.18);
    expect(dailySpend(data([groceries, paid(400, "TRANSFER")], { debts: [loan()] }), DEC, NOW).debtsPaid).toBe(0);
  });

  it("a debt that's also a recurring bill counts once", () => {
    expect(left(data([groceries], { debts: [loan()], recurring: [bill({ name: "Car loan", amount: 400 })] }))).toBe(50);
  });

  it("the days and what's been spent leave debt payments out, as before", () => {
    const r = dailySpend(data([groceries, paid(400)], { debts: [loan()] }), DEC, NOW);
    expect(r.total).toBe(100);
    expect(r.days.find((x) => x.iso === "2026-12-05")!.total).toBe(0);
  });
});

it("goes below zero when what's still to pay passes what's left", () => {
  expect(left(data([groceries], { recurring: [bill({ amount: 1610 })] }))).toBe(-5);
});

it("a past period takes nothing off", () => {
  const r = dailySpend(data([groceries], { recurring: [bill({ startDate: "2026-11-28" })], debts: [loan()] }), "2026-11" as CycleKey, NOW);
  expect([r.billsDue, r.billsOverdue, r.debtsDue]).toEqual([0, 0, 0]);
  expect(leftPerDay(r, NOW)).toBeNull();
});

describe("the Payday plan says the same", () => {
  it.each([
    ["payday the 1st, the 10th", 1, NOW, "2026-12-28"],
    ["payday the 26th, the day after", 26, new Date(2026, 11, 27, 12), "2027-01-03"],
  ])("%s", (_name, cycleStartDay, now, startDate) => {
    vi.setSystemTime(now);
    const d = data([tx({ date: "2026-12-10" }), tx({ amount: 80, date: "2026-12-27" })].filter((t) => new Date(`${t.date}T00:00`) <= now), {
      cycleStartDay, recurring: [bill({ startDate }), bill({ id: "r2", name: "Fund", bucket: "SAVINGS", amount: 50, startDate })], debts: [loan()],
    });
    const dash = computeDashboard(d);
    const key = `${dash.period.year}-${String(dash.period.month).padStart(2, "0")}` as CycleKey;
    const r = dailySpend(d, key, now);
    const plan = paydayPlan({
      income: dash.month.income, spentSoFar: dash.month.needsSpend + dash.month.wantsSpend,
      savingsTarget: dash.budgetTargets.savings, savedSoFar: dash.month.savingsContrib,
      bills: billsThisCycle(d, now).map((b) => ({ ...b, saves: b.bucket === "SAVINGS" })), debts: debtPaymentsDue(d, now),
      dayOfCycle: 0, daysLeft: r.days.filter((x) => x.future).length + 1,
    });
    expect(leftPerDay(r, now)).toBe(plan.perDay);
  });
});
