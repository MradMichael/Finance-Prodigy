// The year plan and Projections agree (docs/plans/year-plan.md, part 8): the same amount a month, in the same order, takes the
// same number of months on both. Projections' own sums are called as its screen calls them. Made-up figures, in amounts that
// divide evenly: Projections starts each stage on a new month, the year plan moves on within one.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeDashboard, toDebtInputs } from "./computeDashboard";
import { simulateDebtPayoff } from "./debtEngine";
import { allocateGoalCapacity, fastestGoalCompletion, type GoalCapacityInput } from "./goalFeasibility";
import { DEFAULT_DATA, type LocalFinancials } from "./localData";
import { projectCompletion } from "./projections";
import { asCycleKey } from "./period";
import { readyTogether, yearPlan, type YearPlan, type YearPlanSettings } from "./yearPlan";
import { SAFETY_NET, debtPot, goalPot } from "./yearPlanWalk";

const made = "2026-01-01T00:00:00.000Z";
const debt = (id: string, balance: number, apr: number, minPayment: number) => ({ id, name: id, balance, openingBalance: balance, apr, minPayment, currency: "USD", createdAt: made });
const goal = (id: string, targetAmount: number, targetDate: string) => ({ id, name: id, emoji: "•", targetAmount, currentAmount: 0, openingAmount: 0, currency: "USD", targetDate, createdAt: made });
const account = (o: object) => ({ ...DEFAULT_DATA, income: 3000, emergencyFundTargetMonths: 0, ...o }) as unknown as LocalFinancials;
/** The plan that puts `amount` a month on top of the minimums, over `cycles` of them. */
const planOf = (d: LocalFinancials, amount: number, o: Partial<YearPlanSettings> = {}, cycles = 12) =>
  yearPlan(d, computeDashboard(d), { living: d.income - amount - d.debts.reduce((s, x) => s + (x.minPayment ?? 0), 0), order: [], ...o }, { cycles });
const months = (p: YearPlan, pot: string) => readyTogether(p, (x) => x.key === pot)!.months;
const goalsOf = (d: LocalFinancials): GoalCapacityInput[] => d.goals.map((g) => ({ id: g.id, name: g.name, targetAmountUSD: g.targetAmount!, currentAmountUSD: 0, targetDate: g.targetDate }));
const now = () => new Date();

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2027-01-02T12:00:00")); });
afterEach(() => vi.useRealTimers());

it.each([250, 300, 420])("the safety net, at $%d a month", (amount) => {
  const d = account({ emergencyFundTargetMonths: 1 }), remaining = computeDashboard(d).emergencyFund.remaining;
  expect(months(planOf(d, amount), SAFETY_NET)).toBe(projectCompletion(remaining, amount, now()).months);
});

describe("debts", () => {
  const d = account({ debts: [debt("Card", 2000, 18, 50), debt("Loan", 3000, 6, 120)] });
  const all = (p: YearPlan) => readyTogether(p, (x) => x.kind === "debt")!.months;
  const payoff = (amount: number, after = 0) => simulateDebtPayoff(toDebtInputs(d.debts, d.lbpRate, [], d), amount, "AVALANCHE", now(), after).months;

  it.each([150, 300, 480, 900])("from the highest rate, at $%d a month on top of the minimums", (amount) => {
    expect(all(planOf(d, amount, {}, 24))).toBe(payoff(amount));
  });

  it("after a safety net that takes 5 months, with the minimums paid meanwhile (part 2)", () => {
    const both = { ...d, emergencyFundTargetMonths: 1 }, amount = computeDashboard(both).emergencyFund.remaining / 5;
    const p = planOf(both, amount, {}, 24);
    expect(months(p, SAFETY_NET)).toBe(5);
    expect(all(p)).toBe(payoff(amount, 5));
  });
});

describe("goals", () => {
  const d = account({ goals: [goal("Trip", 1200, "2027-07-01"), goal("Desk", 600, "2027-10-01"), goal("Bike", 900, "2028-03-01")] });

  it.each([200, 300, 450])("each in full before the next, as Projections' fastest dates, at $%d a month", (amount) => {
    const p = planOf(d, amount);
    expect(d.goals.map((g) => months(p, goalPot(g.id)))).toEqual(fastestGoalCompletion(goalsOf(d), amount, now()).goals.map((g) => (g.monthsToComplete! <= 12 ? g.monthsToComplete : null)));
  });

  it("with the amounts Projections gives each goal set in the plan, its dates", () => {
    const given = allocateGoalCapacity(goalsOf(d), 400, now()).goals;
    const p = planOf(d, 400, { amounts: given.map((g) => ({ pot: goalPot(g.id), from: asCycleKey("2027-01"), amount: g.allocatedMonthlyRateUSD })) });
    // What's over goes back to the first of them, so a goal can come sooner than on Projections, never later.
    for (const g of given) expect(months(p, goalPot(g.id)) ?? 99).toBeLessThanOrEqual(g.projectedMonths!);
  });
});

describe("the date shown beside Projections' own", () => {
  const d = account({ debts: [debt("Card", 500, 0, 50), debt("Loan", 90_000, 0, 100)], goals: [goal("Trip", 100, "2027-07-01")] });
  const p = planOf(d, 250, { order: [debtPot("Card"), goalPot("Trip")] });

  it("several debts are ready when the last one is; one past the year shown has no date", () => {
    expect(readyTogether(p, (x) => x.key === debtPot("Card"))).toEqual({ cycle: "2027-02", months: 2 });
    expect(readyTogether(p, (x) => x.kind === "debt")).toEqual({ cycle: null, months: null });
  });

  it("nothing of that kind in the plan, nothing shown", () => {
    expect(readyTogether(p, (x) => x.kind === "safetyNet")).toBeNull();
  });
});
