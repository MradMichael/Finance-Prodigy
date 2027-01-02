// The other screens follow the year plan (docs/plans/year-plan.md, part 7): the Payday plan card, Day by day and Can I afford
// it? give the same figures as the plan, and without one stay exactly as they were. Made-up figures.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { affordInputsFor, checkAffordability } from "./affordability";
import { billsThisCycle } from "./billsBeforePayday";
import { computeDashboard } from "./computeDashboard";
import { dailySpend, leftPerDay } from "./dailySpend";
import { debtPaymentsDue } from "./debtPaymentsDue";
import { DEFAULT_DATA, PAYDAY_LOG_FROM_START, type LocalFinancials, type StoredTransaction } from "./localData";
import { paydayPlan } from "./paydayPlan";
import { asCycleKey, currentCycleKey } from "./period";
import { followedPlan } from "./yearPlanFollowed";

let n = 0;
const made = "2026-01-01T00:00:00.000Z";
const tx = (o: Partial<StoredTransaction>) => ({ id: `f${n++}`, amount: 100, currency: "USD", bucket: "NEEDS", description: "Groceries", category: "groceries", date: "2027-01-03", paymentMethod: "cash", createdAt: "2027-01-03T10:00:00.000Z", ...o }) as StoredTransaction;
const bill = (id: string, amount: number, day: string, o: object = {}) => ({ id, name: id, emoji: "•", amount, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: day, endDate: null, totalAmount: null, createdAt: made, ...o });
const ACCOUNT = {
  ...DEFAULT_DATA, income: 2400, lbpRate: 100_000, emergencyFundTargetMonths: 1, emergencyFundBalance: 100, emergencyFundOpeningBalance: 100,
  recurring: [bill("Rent", 500, "2027-01-20"), bill("Club", 40, "2027-01-15", { bucket: "SAVINGS" }), bill("Phone", 3_000_000, "2027-01-25", { currency: "LBP" }), bill("Insurance", 600, "2027-07-10", { frequency: "yearly" })],
  debts: [{ id: "card", name: "Card", balance: 900, openingBalance: 900, apr: 12, minPayment: 60, currency: "USD", createdAt: made }],
  goals: [{ id: "trip", name: "Trip", emoji: "•", targetAmount: 1500, currentAmount: 0, openingAmount: 0, currency: "USD", targetDate: "2028-09-01", createdAt: made }],
  transactions: [tx({ amount: 130 }), tx({ amount: 45, bucket: "WANTS", date: "2027-01-06" }), tx({ amount: 80, bucket: "INCOME", description: "Gift", category: "gift", date: "2027-01-05" }), tx({ amount: 70, bucket: "SAVINGS", goalId: "trip", category: "goal", date: "2027-01-04" })],
  yearPlan: { living: 900, order: [] },
} as unknown as LocalFinancials;
const from26 = { cycleStartDay: 26, paydayLog: [{ fromKey: PAYDAY_LOG_FROM_START, day: 26 }] };

const ACCOUNTS: [string, LocalFinancials][] = [
  ["calendar months", ACCOUNT],
  ["payday the 26th", { ...ACCOUNT, ...from26 } as LocalFinancials],
  ["an amount set, and pay typed for this cycle", { ...ACCOUNT, yearPlan: { living: 900, order: ["goal:trip"], amounts: [{ pot: "goal:trip", from: asCycleKey("2026-12"), amount: 250 }], pay: [{ from: asCycleKey("2026-12"), amount: 2900 }] } }],
  ["more living money than the pay leaves", { ...ACCOUNT, yearPlan: { living: 2300, order: [] } }],
  ["nothing left to fill", { ...ACCOUNT, goals: [], debts: [], emergencyFundTargetMonths: 0 }],
];

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2027-01-08T12:00:00")); });
afterEach(() => vi.useRealTimers());

/** The Payday plan card's figures. */
const card = (d: LocalFinancials) => {
  const dash = computeDashboard(d), f = followedPlan(d, dash);
  const day = dailySpend(d, currentCycleKey(dash.anchor, d.paydayLog ?? 1), dash.anchor).days.findIndex((x) => x.iso === "2027-01-08");
  return paydayPlan({
    income: f?.pay ?? dash.month.income, spentSoFar: dash.month.needsSpend + dash.month.wantsSpend, savedSoFar: dash.month.savingsContrib,
    savingsTarget: f?.savingsTarget ?? Math.max(0, dash.budgetTargets.savings),
    bills: billsThisCycle(d, dash.anchor).map((b) => ({ ...b, saves: b.bucket === "SAVINGS" })), debts: debtPaymentsDue(d, dash.anchor), dayOfCycle: day, daysLeft: 31 - day,
  });
};

describe.each(ACCOUNTS)("with a year plan: %s", (_, d) => {
  it("the Payday plan card still has the plan's own amount to save, and its living money left", () => {
    const f = followedPlan(d, computeDashboard(d))!, c = card(d);
    expect(c.stillToSave).toBe(f.stillToPut);
    expect(c.leftToSpend).toBeCloseTo(f.plan.now.livingLeft + f.plan.cycles[0].spare - f.plan.cycles[0].short, 2);
  });

  it("Day by day's Left per day is the card's amount a day", () => {
    const dash = computeDashboard(d), f = followedPlan(d, dash)!;
    const r = dailySpend(d, currentCycleKey(dash.anchor, d.paydayLog ?? 1), dash.anchor, { budget: f.toSpend });
    expect(r.days).toHaveLength(31);
    expect(leftPerDay(r, dash.anchor)).toBeCloseTo(card(d).leftToSpend / (31 - r.days.findIndex((x) => x.iso === "2027-01-08")), 2);
  });

  it("Can I afford it? has the card's amount free for one payment", () => {
    const r = checkAffordability(affordInputsFor(d, computeDashboard(d), 10, "once"));
    expect(r.free).toBeCloseTo(card(d).leftToSpend, 2);
  });
});

describe("Can I afford it?, every month", () => {
  it("goes by what an average cycle of the plan has over, and then by what it sets aside", () => {
    const dash = computeDashboard(ACCOUNT), { average } = followedPlan(ACCOUNT, dash)!;
    const inputs = affordInputsFor(ACCOUNT, dash, 20, "monthly");
    expect(inputs).toMatchObject({ fromYearPlan: true, usualFromThisCycle: false, usualMonthLeft: average.spare, monthlySavings: average.setAside, income: 2400 });
    // A year of pay is rent, phone, club, insurance, the card, living money, what's put away and what's over.
    expect(checkAffordability({ ...inputs, priceUSD: average.spare + average.setAside + 5 })).toMatchObject({ verdict: "doesnt_fit", shortAfterSavings: 5 });
    expect(checkAffordability({ ...inputs, priceUSD: average.spare + 1 }).verdict).toBe("save_less");
  });

  it("someone with no salary in Setup gets an answer from the pay they typed", () => {
    const d = { ...ACCOUNT, income: 0, yearPlan: { living: 700, order: [], pay: [{ from: asCycleKey("2027-01"), amount: 1800 }] } } as LocalFinancials;
    expect(affordInputsFor(d, computeDashboard(d), 20, "monthly").income).toBe(1800);
  });
});

describe("without a year plan nothing changes", () => {
  const { yearPlan: _, ...rest } = ACCOUNT;
  const d = rest as LocalFinancials, dash = () => computeDashboard(d);

  it("there's nothing to follow", () => expect(followedPlan(d, dash())).toBeNull());

  it("the card keeps the Budget's target, and Can I afford it? the Budget's savings", () => {
    expect(card(d).stillToSave).toBeCloseTo(dash().budgetTargets.savings - dash().month.savingsContrib - 40, 2);
    const i = affordInputsFor(d, dash(), 20, "once");
    expect(i.fromYearPlan).toBeUndefined();
    expect([i.income, i.monthlySavings]).toEqual([2400, dash().budgetTargets.savings]);
  });

  it("an earlier cycle in Day by day keeps its own budget, plan or not", () => {
    const now = new Date();
    expect(dailySpend(ACCOUNT, asCycleKey("2026-12"), now, { budget: 1 }).budget).toBe(dailySpend(d, asCycleKey("2026-12"), now).budget);
  });
});
