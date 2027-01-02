// What the Year plan page says (docs/plans/year-plan.md, part 4): each sentence from a made-up account.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeDashboard } from "./computeDashboard";
import { DEFAULT_DATA, PAYDAY_LOG_FROM_START, type LocalFinancials, type StoredGoal, type StoredRecurring } from "./localData";
import { asCycleKey } from "./period";
import { suggestedSettings, yearPlan, type YearPlanSettings } from "./yearPlan";
import { endingLine, leftOutLines, livingLine, movedLine, potLate, potName, potWhen, yearHeadline } from "./yearPlanWords";

const made = "2026-01-01T00:00:00.000Z";
const goal = (id: string, targetAmount: number | null, targetDate: string, o: Partial<StoredGoal> = {}) =>
  ({ id, name: id, emoji: "🎯", targetAmount, currentAmount: 0, openingAmount: 0, currency: "USD", targetDate, createdAt: made, ...o }) as StoredGoal;
const bill = (id: string, amount: number, o: Partial<StoredRecurring> = {}) =>
  ({ id, name: id, emoji: "🧾", amount, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: "2027-01-05", endDate: null, totalAmount: null, createdAt: made, ...o }) as StoredRecurring;
const account = (o: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, income: 2000, emergencyFundTargetMonths: 0, ...o }) as LocalFinancials;
const planOf = (d: LocalFinancials, o: Partial<YearPlanSettings> = {}) => yearPlan(d, computeDashboard(d), { living: 1000, order: [], ...o });
/** Payday the 26th. */
const from26 = { cycleStartDay: 26, paydayLog: [{ fromKey: PAYDAY_LOG_FROM_START, day: 26 }] };

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2027-01-02T12:00:00")); });
afterEach(() => vi.useRealTimers());

describe("the line at the top", () => {
  it("a year that adds up", () => {
    const d = account({ goals: [goal("Trip", 900, "2027-06-10")] });
    expect(yearHeadline(d, planOf(d))).toEqual({ title: "The year adds up", lines: ["All 12 pay cycles are covered."] });
  });

  it("one that doesn't: each short cycle and each late goal", () => {
    const d = account({ recurring: [bill("School fees", 1400, { frequency: "biannually", startDate: "2027-03-10" })], goals: [goal("Car", 9000, "2027-06-01")] });
    expect(yearHeadline(d, planOf(d))).toEqual({ title: "The year doesn't add up yet", lines: ["Mar 2027 is $400 short.", "Sep 2027 is $400 short.", "Car won't be ready by its date, 01/06/2027."] });
  });

  it("more than three are counted, with the first short cycle named", () => {
    const d = account({ recurring: [bill("Rent", 1100)], goals: ["a", "b", "c", "e"].map((id) => goal(id, 500, "2027-06-01")) });
    expect(yearHeadline(d, planOf(d)).lines).toEqual(["12 pay cycles are short of money.", "Jan 2027 is $100 short.", "4 goals won't be ready by their dates."]);
  });
});

describe("a pot", () => {
  it("when it's ready, named as its cycle is", () => {
    const d = account({ goals: [goal("Trip", 2500, "2027-06-10"), goal("House", 90_000, "2040-01-01")] });
    expect(planOf(d).pots.map((p) => [potName(p), potWhen(d, p), potLate(p)])).toEqual([["Trip", "Ready: Mar 2027", null], ["House", "After the year shown", null]]);
    const payday = account({ ...from26, goals: d.goals });
    expect(potWhen(payday, planOf(payday).pots[0])).toBe("Ready: 26 Feb – 25 Mar");
  });

  it("later than its own date", () => {
    const d = account({ goals: [goal("Trip", 2500, "2027-02-10")] });
    expect(potLate(planOf(d).pots[0])).toBe("Later than its date, 10/02/2027");
  });

  it("the safety net has its own name, and a debt is paid off", () => {
    const d = account({ emergencyFundTargetMonths: 1, debts: [{ id: "c", name: "Card", balance: 300, openingBalance: 300, apr: 0, minPayment: 50, currency: "USD", createdAt: made }] });
    expect(planOf(d).pots.map((p) => `${potName(p)}: ${potWhen(d, p)}`)).toEqual(["Safety net: Ready: Feb 2027", "Card: Paid off: Feb 2027"]);
  });
});

it("a pot that moved since the plan was kept", () => {
  const d = account({ goals: [goal("Trip", 2500, "2027-06-10"), goal("House", 90_000, "2040-01-01")] });
  const [trip, house] = planOf(d).pots, may = asCycleKey("2027-05");
  expect(movedLine(d, { pot: trip, now: trip.readyIn, then: asCycleKey("2027-02"), later: true })).toBe("Trip: Mar 2027, planned for Feb 2027");
  expect(movedLine(d, { pot: house, now: null, then: may, later: true })).toBe("House: after the year shown, planned for May 2027");
  expect(movedLine(d, { pot: house, now: may, then: null, later: false })).toBe("House: May 2027, planned for later");
});

it("a payment that ends says what it frees, and from when; a yearly one only that it was the last", () => {
  const d = account({ recurring: [bill("Laptop", 100, { endDate: "2027-04-30" }), bill("Course", 300, { frequency: "yearly", startDate: "2027-04-02", endDate: "2027-05-01" })] });
  const p = planOf(d);
  expect(p.cycles[3].ending.map((e) => endingLine(d, p, 3, e)).sort()).toEqual(["Course: last payment.", "Laptop ends: $100 more each cycle from May 2027."]);
});

it("where the suggested living money comes from", () => {
  expect(livingLine({ amount: 640, from: "cycles", cycles: 3 })).toBe("Living money is $640 a cycle: the average of 3 finished cycles, without bills and debt payments.");
  expect(livingLine({ amount: 640, from: "cycles", cycles: 1 })).toBe("Living money is $640 a cycle: what you spent in 1 finished cycle, without bills and debt payments.");
  expect(livingLine({ amount: 900, from: "budget", cycles: 0 })).toBe("Living money is $900 a cycle: your Budget, less bills and debt payments. Once a cycle has finished, it follows what you spend.");
});

it("what's left out is named, with the reason", () => {
  const d = account({ goals: [goal("Bike", 300, "2027-08-01", { pausedAt: made }), goal("Gift", null, "2027-08-01")], recurring: [bill("Gym", null as never)] });
  expect(leftOutLines(yearPlan(d, computeDashboard(d), suggestedSettings(d, computeDashboard(d))))).toEqual(["Not in the plan, something is missing: Gift and Gym.", "Not in the plan, paused: Bike."]);
  expect(leftOutLines(planOf(account()))).toEqual([]);
});
