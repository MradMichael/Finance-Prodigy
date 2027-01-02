// "What if" on the year plan (docs/plans/year-plan.md, part 9): the same plan with the living money over by an amount each
// cycle, or one thing costing more. It saves nothing. Made-up figures.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeDashboard } from "./computeDashboard";
import { DEFAULT_DATA, type LocalFinancials } from "./localData";
import { yearPlan } from "./yearPlan";
import { whatIf, whatIfLines, type WhatIf } from "./yearPlanWhatIf";
import { SAFETY_NET, debtPot, goalPot } from "./yearPlanWalk";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2027-01-02T12:00:00")); });
afterEach(() => vi.useRealTimers());

const made = "2026-01-01T00:00:00.000Z";
/** $2,000 a month with $1,500 of living money and a loan's $100 minimum: $400 a cycle for the loan, then the trip. */
const DATA = {
  ...DEFAULT_DATA, income: 2000, emergencyFundTargetMonths: 0, lbpRate: 90_000,
  debts: [{ id: "Loan", name: "Loan", balance: 1000, openingBalance: 1000, apr: 0, minPayment: 100, currency: "USD", createdAt: made }],
  goals: [{ id: "Trip", name: "Trip", emoji: "•", targetAmount: 1200, currentAmount: 0, openingAmount: 0, currency: "USD", targetDate: "2027-07-10", createdAt: made }],
} as unknown as LocalFinancials;
const settings = { living: 1500, order: [] };
const tried = (w: Partial<WhatIf>, d = DATA) => whatIf(d, computeDashboard(d), settings, { livingOver: 0, ...w });
const ready = (r: ReturnType<typeof tried>) => r.plan.pots.map((p) => p.readyIn);

it("with nothing tried, it's the plan", () => {
  const r = tried({});
  expect(r.plan).toEqual(yearPlan(DATA, computeDashboard(DATA), settings));
  expect(r.moved).toEqual([]);
});

describe("living money over each cycle", () => {
  it("leaves less for the rest, so they're ready later", () => {
    // $500 a cycle with the minimum: the loan in Feb, the trip's $1,200 from March on. With $200 less, $300 a cycle.
    expect(ready(tried({}))).toEqual(["2027-02", "2027-05"]);
    const r = tried({ livingOver: 200 });
    expect(ready(r)).toEqual(["2027-04", "2027-08"]);
    expect(r.moved.map((m) => [m.pot.key, m.then, m.now])).toEqual([[debtPot("Loan"), "2027-02", "2027-04"], [goalPot("Trip"), "2027-05", "2027-08"]]);
  });

  it("more than there is: $200 short while the loan's minimum runs, $100 after it", () => {
    expect(tried({ livingOver: 600 }).plan.cycles.map((c) => c.short)).toEqual([...Array(10).fill(200), 100, 100]);
  });
});

describe("one thing costs more", () => {
  it("a goal: it's ready later, and what comes before it stays", () => {
    const r = tried({ more: { pot: goalPot("Trip"), amount: 800 } });
    expect(ready(r)).toEqual(["2027-02", "2027-06"]);
    expect(r.plan.pots[1].target).toBe(2000);
  });

  it("a debt: what's owed is more, and the goal after it waits", () => {
    const r = tried({ more: { pot: debtPot("Loan"), amount: 500 } });
    expect(ready(r)).toEqual(["2027-03", "2027-06"]);
  });

  it("the safety net", () => {
    const d = { ...DATA, emergencyFundTargetMonths: 1 } as LocalFinancials;
    const was = tried({}, d).plan.pots[0], now = tried({ more: { pot: SAFETY_NET, amount: 400 } }, d).plan.pots[0];
    expect(now.target).toBe(was.target! + 400);
    expect(now.readyIn! > was.readyIn!).toBe(true);
  });

  it("is in the goal's own currency", () => {
    const d = { ...DATA, goals: [{ ...DATA.goals[0], currency: "LBP", targetAmount: 1200 * 90_000 }] } as LocalFinancials;
    expect(tried({ more: { pot: goalPot("Trip"), amount: 800 * 90_000 } }, d).plan.pots[1].target).toBeCloseTo(2000, 6);
  });
});

describe("what it says", () => {
  const says = (w: Partial<WhatIf>) => whatIfLines(DATA, tried(w));

  it("still covered: what moves", () => {
    expect(says({ livingOver: 80 })).toEqual({ title: "The year still adds up.", lines: ["Loan: Mar 2027, planned for Feb 2027", "Trip: Jun 2027, planned for May 2027"] });
  });

  it("no longer covered: what stands in the way, then what moves", () => {
    expect(says({ livingOver: 200 })).toEqual({ title: "The year wouldn't add up.", lines: ["Trip won't be ready by its date, 10/07/2027.", "Loan: Apr 2027, planned for Feb 2027", "Trip: Aug 2027, planned for May 2027"] });
  });

  it("nothing moves", () => {
    expect(says({ more: { pot: goalPot("Trip"), amount: 50 } })).toEqual({ title: "The year still adds up.", lines: ["Nothing moves in the year shown."] });
  });
});
