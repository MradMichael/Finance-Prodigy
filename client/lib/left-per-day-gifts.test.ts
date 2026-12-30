// "Left per day" counts one-time income (docs/plans/left-per-day-gifts.md).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { dailySpend, leftPerDay, calendarOf } from "./dailySpend";
import { computeDashboard, periodTotals } from "./computeDashboard";
import { paydayPlan } from "./paydayPlan";
import { billsThisCycle } from "./billsBeforePayday";
import { DEFAULT_DATA, paydayOf, type LocalFinancials, type StoredRecurring, type StoredTransaction } from "./localData";
import { currentCycleKey, type CycleKey } from "./period";

let n = 0;
const tx = (o: Partial<StoredTransaction>): StoredTransaction =>
  ({ id: `g${n++}`, amount: 100, currency: "USD", bucket: "NEEDS", description: "Groceries", category: "groceries", date: "2026-12-06", paymentMethod: "cash", createdAt: "2026-12-06T10:00:00.000Z", ...o }) as StoredTransaction;
const gift = (o: Partial<StoredTransaction> = {}) => tx({ amount: 300, bucket: "INCOME", description: "Gift", category: undefined, date: "2026-12-05", ...o });
const rent = { id: "r1", name: "Rent", amount: 600, currency: "USD", bucket: "NEEDS", frequency: "monthly", startDate: "2026-12-28", createdAt: "2026-12-01T00:00:00.000Z" } as StoredRecurring;

const NOW = new Date(2026, 11, 10, 12); // 22 days left of December, today included
const DEC = "2026-12" as CycleKey;
const NOV = "2026-11" as CycleKey;
const groceries = tx({});
const data = (transactions: StoredTransaction[], o: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 2000, budgetRule: "50-30-20", lbpRate: 100_000, recurring: [rent], transactions: [groceries, ...transactions], ...o }) as LocalFinancials;
const budget = (d: LocalFinancials, key = DEC) => dailySpend(d, key, NOW).budget;
const left = (d: LocalFinancials) => leftPerDay(dailySpend(d, DEC, NOW), NOW);
const planPerDay = (d: LocalFinancials) => {
  const dash = computeDashboard(d);
  return paydayPlan({
    income: dash.month.income, spentSoFar: dash.month.needsSpend + dash.month.wantsSpend,
    savingsTarget: dash.budgetTargets.savings, savedSoFar: dash.month.savingsContrib,
    bills: billsThisCycle(d, NOW), debts: [], dayOfCycle: 0, daysLeft: 22,
  }).perDay;
};

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
afterEach(() => vi.useRealTimers());

describe("a gift raises Left per day", () => {
  it("by its Needs and Wants share: ($2,300 x 80% - $100 - $600) / 22", () => {
    expect(left(data([]))).toBe(40.91);
    expect(left(data([gift()]))).toBe(51.82);
  });

  it("as the Payday plan does, in dollars, lira or another currency, and dated ahead", () => {
    const eur = { rates: { EUR: { value: 0.5, updatedAt: "2026-12-01T00:00:00.000Z", log: [{ from: "2026-12-01", value: 0.5 }] } } } as unknown as Partial<LocalFinancials>;
    const cases: [LocalFinancials, number][] = [
      [data([gift()]), 51.82],
      [data([gift({ amount: 30_000_000, currency: "LBP" })]), 51.82],
      [data([gift({ amount: 150, currency: "EUR" })], eur), 51.82],
      [data([gift({ date: "2026-12-20" })]), 51.82],
      [data([gift(), gift({ amount: 200, description: "Bonus" })]), 59.09],
      [data([gift()], { budgetRule: "custom", budgetCustomNeeds: 60, budgetCustomWants: 10 }), 41.36],
    ];
    for (const [d, want] of cases) {
      expect(left(d)).toBe(want);
      expect(planPerDay(d)).toBe(want);
    }
  });

  it("at its own day's rate, not today's", () => {
    const d = data([gift({ amount: 27_000_000, currency: "LBP" })], { lbpRateLog: [{ from: "2026-12-01", value: 90_000 }, { from: "2026-12-08", value: 100_000 }] } as Partial<LocalFinancials>);
    expect(budget(d)).toBe(1840);
  });
});

describe("what isn't one-time income", () => {
  it("a transfer, money saved, a deleted entry, one with no amount, and one from another cycle add nothing", () => {
    for (const t of [
      gift({ bucket: "TRANSFER", amount: -300 }), gift({ bucket: "TRANSFER", amount: 300 }), gift({ bucket: "SAVINGS" }),
      gift({ deletedAt: "2026-12-06T00:00:00.000Z" }), gift({ amount: null as unknown as number }),
      gift({ date: "2026-11-30" }), gift({ date: "2027-01-01" }),
    ]) expect(budget(data([t]))).toBe(1600);
  });

  it("one with no rate on its day isn't counted, and is named", () => {
    const r = dailySpend(data([gift({ currency: "EUR" })]), DEC, NOW);
    expect(r.budget).toBe(1600);
    expect(r.leftOut).toEqual([{ description: "Gift", currency: "EUR", iso: "2026-12-05" }]);
  });

  it("it isn't spending: the days and the total stay as they are", () => {
    const r = dailySpend(data([gift()]), DEC, NOW);
    expect(r.total).toBe(100);
    expect(r.days.find((d) => d.iso === "2026-12-05")!.total).toBe(0);
  });
});

it("follows the pay cycle: with payday the 26th, a gift of 27 November is this cycle's", () => {
  const d = data([gift({ date: "2026-11-27" })], { cycleStartDay: 26 });
  expect(budget(d, currentCycleKey(NOW, paydayOf(d)))).toBe(1840);
});

it("a past period's budget is the income its other figures use", () => {
  const d = data([gift({ date: "2026-11-05" })]);
  expect(budget(d, NOV)).toBe(1840);
  expect(budget(d, NOV)).toBe(periodTotals(d, NOV, NOW).income * 0.8);
});

it("with no salary, income alone gives a budget; with neither there's none", () => {
  expect(budget(data([gift()], { income: 0 }))).toBe(240);
  expect(budget(data([], { income: 0 }))).toBeNull();
});

it("a day's shade goes by the daily budget with the gift in it", () => {
  const spent = tx({ amount: 55, date: "2026-12-08" });
  const level = (d: LocalFinancials) => calendarOf(dailySpend(d, DEC, NOW), NOW).cells.find((c) => c.iso === "2026-12-08")!.level;
  expect(level(data([spent]))).toBe(2); // $51.61 a day
  expect(level(data([spent, gift()]))).toBe(1); // $59.35 a day
});
