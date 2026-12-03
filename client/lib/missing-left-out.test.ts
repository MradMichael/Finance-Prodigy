// TODO 152, PR B (owner, 2026-12-02: M2 to M7). A row whose figure is missing is left out of totals, plans and net worth: every
// figure ESSA works out is what it is for the same account without that row. Except M3: what's saved toward a goal whose target
// is missing still counts (that money is known). M7: a debt with only its minimum or APR missing keeps its balance in the totals
// and net worth, and is left out of the payoff plan. A 0 that was typed is a 0, as before.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { computeDashboard, computeHoldingsByCurrency, toDebtInputs } from "./computeDashboard";
import { DEFAULT_DATA, debtPayoff, goalAchievement, type LocalFinancials } from "./localData";
import { buildReportHtml } from "./printReport";
import { spentByBucket, spentByCategory } from "./spending";
import { tripActual } from "./trips";
import { sheet } from "./foreignCash";
import { notCountedLine, MISSING_EDIT, MISSING_READD, MISSING_UPDATE } from "./missing";

const NOW = new Date("2026-12-02T10:00:00");
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });

const AT = "2026-11-20T09:00:00.000Z";
const CAR = { id: "a1", name: "Amber car", value: 2000, currency: "USD", createdAt: AT };
const LOAN = { id: "d1", name: "Birch loan", openingBalance: 900, balance: 900, apr: 10, minPayment: 60, currency: "USD", createdAt: AT };
const BIKE = { id: "g1", name: "Cedar bike", emoji: "B", targetAmount: 900, currentAmount: 0, openingAmount: 150, currency: "USD", targetDate: "2027-06-01", createdAt: AT };
const RENT = { id: "r1", name: "Dune rent", emoji: "R", amount: 700, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: "2026-06-15", endDate: null, totalAmount: null, createdAt: AT };
const WALLET = { id: "b1", name: "Elm wallet", paymentMethod: "cash", currency: "USD", startingBalance: 300, startingDate: "2026-11-01" };
const TEA = { id: "x1", amount: 40, currency: "USD", bucket: "WANTS", description: "Tea", date: "2026-12-01", paymentMethod: "cash", createdAt: AT, updatedAt: AT };
/** A known account: one of each, with figures. */
const KNOWN = { assets: [CAR], debts: [LOAN], goals: [BIKE], recurring: [RENT], trackedBalances: [WALLET], transactions: [TEA] };
const acct = (o: object = {}) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, emergencyFundBalance: 500, emergencyFundOpeningBalance: 500, recurringModelNoticeSeen: true, ...KNOWN, ...o }) as unknown as LocalFinancials;
/** The same account with one more row, whose figure is missing. */
const plus = (list: keyof typeof KNOWN, row: object) => acct({ [list]: [...(KNOWN[list] as object[]), row] });

/** What the screens are given, as numbers and plans: everything a missing row must leave alone. */
function figures(d: LocalFinancials) {
  const x = computeDashboard(d);
  return {
    netWorth: { total: x.netWorth.total, assets: x.netWorth.assets, liabilities: x.netWorth.liabilities, tier: x.netWorth.tier },
    debt: x.debt, health: x.health.score, components: x.health.components.map((c) => [c.key, c.score]),
    fund: x.emergencyFund, month: x.month, renewals: x.upcomingRenewals.map((r) => [r.name, r.amount]),
    checks: x.balanceChecks.map((b) => [b.name, b.nowNative]), alerts: x.alerts.map((a) => a.id),
    encouragements: x.encouragements, goals: x.goals.filter((g) => !g.missing).map((g) => [g.name, g.achieved, g.projection]),
    holdings: computeHoldingsByCurrency(d, 89_500), plan: toDebtInputs(d.debts, 89_500, d.transactions, d),
  };
}

describe("left out: the same figures as the account without the row", () => {
  it.each([
    ["an asset with no value", "assets", { ...CAR, id: "a2", name: "Lira flat", value: null }],
    ["a debt with no balance", "debts", { ...LOAN, id: "d2", name: "Oak loan", openingBalance: null, balance: null }],
    ["a recurring payment with no amount", "recurring", { ...RENT, id: "r2", name: "Gym", amount: null }],
    // On cash, as the wallet: the tea would be its spending alone.
    ["a tracked balance with no starting figure", "trackedBalances", { ...WALLET, id: "b2", name: "Fir card", startingBalance: null }],
    ["an entry with no amount", "transactions", { ...TEA, id: "x2", amount: null, description: "Cake" }],
    ["an entry whose amount is NaN (in memory)", "transactions", { ...TEA, id: "x3", amount: NaN, description: "Bun" }],
    ["a goal with no saved figure (from before openings)", "goals", { ...BIKE, id: "g2", name: "Dove camera", openingAmount: undefined, currentAmount: null }],
    ["a goal whose opening is NaN (in memory)", "goals", { ...BIKE, id: "g3", name: "Elm kite", openingAmount: NaN }],
  ] as const)("%s", (_w, list, row) => {
    expect(figures(plus(list, row))).toEqual(figures(acct()));
  });
});

describe("what isn't counted is named, for the line under each total", () => {
  it("each list where it's missing from", () => {
    const d = acct({
      assets: [CAR, { ...CAR, id: "a2", name: "Lira flat", value: null }],
      debts: [LOAN, { ...LOAN, id: "d2", name: "Oak loan", openingBalance: null }, { ...LOAN, id: "d3", name: "Pine card", minPayment: null }],
      goals: [BIKE, { ...BIKE, id: "g2", name: "Dove camera", targetAmount: null }, { ...BIKE, id: "g3", name: "Hazel desk", openingAmount: undefined, currentAmount: null }],
      recurring: [RENT, { ...RENT, id: "r2", name: "Gym", amount: null }],
      trackedBalances: [WALLET, { ...WALLET, id: "b2", name: "Fir card", startingBalance: null }],
    });
    expect(computeDashboard(d).notCounted).toEqual({
      netWorth: ["Lira flat", "Oak loan", "Hazel desk", "Fir card"],
      debts: ["Oak loan"],
      debtPlan: ["Oak loan", "Pine card"],
      plan: ["Oak loan", "Pine card", "Dove camera", "Hazel desk"],
      goals: ["Dove camera", "Hazel desk"],
      recurring: ["Gym"],
      holdings: ["Lira flat", "Hazel desk", "Fir card"],
      // PR B2: entries whose amount is missing (none here; lib/missing-entries.test.ts has them).
      debtEntries: {}, safetyNet: [], netWorthEntries: [],
      walletEntries: {}, month: [], sixMonths: [], // PR B3a: none here
    });
  });
  it("none on a known account", () => {
    expect(computeDashboard(acct()).notCounted).toEqual({ netWorth: [], debts: [], debtPlan: [], plan: [], goals: [], recurring: [], holdings: [], debtEntries: {}, safetyNet: [], netWorthEntries: [], walletEntries: {}, month: [], sixMonths: [] });
  });
  it("the words", () => {
    expect(MISSING_EDIT).toBe("Amount missing: edit or remove");
    expect(MISSING_READD).toBe("Amount missing: remove it and add it again");
    expect(MISSING_UPDATE).toBe("Amount missing: update or remove");
    expect(notCountedLine(["Birch loan"])).toBe("Not counted, amount missing: Birch loan.");
    expect(notCountedLine(["Birch loan", "Dune rent"])).toBe("Not counted, amount missing: Birch loan and Dune rent.");
    expect(notCountedLine(["A", "B", "C"])).toBe("Not counted, amount missing: A, B and C.");
  });
});

it("a goal with a figure missing takes no share of what's saved: the other goals' pace is the same", () => {
  const SAVE = { ...TEA, id: "s1", amount: 50, bucket: "SAVINGS", description: "Save" };
  const pace = (d: LocalFinancials) => computeDashboard(d).goals.find((g) => g.name === "Cedar bike")!.projection.paceRatio;
  const base = acct({ transactions: [TEA, SAVE] });
  expect(pace(base)).toBeGreaterThan(0);
  expect(pace(base)).toBeLessThan(1);
  for (const missing of [{ openingAmount: undefined, currentAmount: null }, { targetAmount: null }]) {
    expect(pace(acct({ transactions: [TEA, SAVE], goals: [BIKE, { ...BIKE, id: "g2", name: "Hazel desk", ...missing }] }))).toBe(pace(base));
  }
});

describe("M3: a goal whose target is missing", () => {
  const d = () => plus("goals", { ...BIKE, id: "g2", name: "Dove camera", targetAmount: null, openingAmount: 400 });
  it("what's saved toward it counts in net worth and cash and assets", () => {
    const with400 = computeDashboard(d()).netWorth.total, without = computeDashboard(acct()).netWorth.total;
    expect(with400 - without).toBe(400);
    expect(computeHoldingsByCurrency(d(), 89_500).usdAssets - computeHoldingsByCurrency(acct(), 89_500).usdAssets).toBe(400);
  });
  it("isn't achieved, has no percent or pace, and leaves the score, the plan and its momentum alone", () => {
    const x = computeDashboard(d());
    const g = x.goals.find((q) => q.name === "Dove camera")!;
    expect(g).toMatchObject({ missing: true, achieved: false, targetAmount: null, currentAmount: 400 });
    expect(goalAchievement(d().goals[1], d())).toEqual({ achieved: false, on: null });
    expect(x.health.score).toBe(computeDashboard(acct()).health.score);
  });
  it("a typed target of 0 is still met, as before", () => {
    const z = plus("goals", { ...BIKE, id: "g2", name: "Dove camera", targetAmount: 0 });
    expect(goalAchievement(z.goals[1], z).achieved).toBe(true);
  });
});

describe("M7: a debt with only its minimum or its APR missing", () => {
  it.each([["minimum", { minPayment: null }], ["APR", { apr: null }]])("%s: its balance counts in the totals and net worth; it's left out of the payoff plan", (_w, o) => {
    const d = plus("debts", { ...LOAN, id: "d2", name: "Pine card", openingBalance: 400, ...o });
    const x = computeDashboard(d), base = computeDashboard(acct());
    expect(x.debt.totalBalance).toBe(base.debt.totalBalance + 400);
    expect(x.debt.count).toBe(2);
    expect(x.netWorth.total).toBe(base.netWorth.total - 400);
    expect(toDebtInputs(d.debts, 89_500, d.transactions, d).map((i) => i.name)).toEqual(["Birch loan"]);
    expect(x.debt.plan).toEqual(base.debt.plan);
    expect(x.notCounted.plan).toEqual(["Pine card"]);
    expect(x.notCounted.debtPlan).toEqual(["Pine card"]);
    expect(x.notCounted.debts).toEqual([]);
  });
});

it("M7: the only debt with its minimum missing: no plan, so no debt-free date", () => {
  const x = computeDashboard(acct({ debts: [{ ...LOAN, minPayment: null }] }));
  expect(x.debt.plan).toBeNull();
  expect(x.debt.totalBalance).toBe(900);
});

describe("the other sums, with an entry whose amount is NaN (in memory)", () => {
  it("the spending rule, as the screens call it with their own lists (Transactions, Categories, This month)", () => {
    const rows = [TEA, { ...TEA, id: "x9", amount: NaN }, { ...TEA, id: "x8", amount: null }] as unknown as LocalFinancials["transactions"];
    expect(spentByBucket(rows, (t) => t.amount)).toEqual(spentByBucket([TEA] as unknown as LocalFinancials["transactions"], (t) => t.amount));
    expect([...spentByCategory(rows, (t) => t.amount)]).toEqual([...spentByCategory([TEA] as unknown as LocalFinancials["transactions"], (t) => t.amount)]);
  });
  it("a trip's spending", () => {
    const trip = { id: "t1", name: "Fir trip", startDate: "2026-11-28", endDate: "2026-12-05", budgetUSD: 500, createdAt: AT, updatedAt: AT };
    const tagged = (o: object) => acct({ trips: [trip], transactions: [{ ...TEA, tripId: "t1" }, ...[o].filter((r) => Object.keys(r).length)] });
    expect(tripActual(tagged({ ...TEA, id: "x9", amount: NaN, tripId: "t1" }), trip as never).totalUSD).toBe(tripActual(tagged({}), trip as never).totalUSD);
  });
  it("a foreign cash sheet: the line is there with no figure, and the balance doesn't move", () => {
    const e = (id: string, amount: number | null) => ({ id, kind: "in", code: "EUR", amount, date: "2026-12-01", description: id, createdAt: AT, updatedAt: AT });
    const s = sheet(acct({ foreignEntries: [e("a", 20), e("b", NaN), e("c", null)] }), "EUR");
    expect(s.balance).toBe(20);
    expect(s.lines.map((l) => l.delta)).toEqual([20, null, null]);
  });
});

describe("a debt with no balance isn't paid off, and nothing says there are no debts", () => {
  it("not paid off", () => {
    const d = acct({ debts: [{ ...LOAN, openingBalance: null, balance: null }] });
    expect(debtPayoff(d.debts[0], d.transactions, d)).toEqual({ paidOff: false, on: null });
  });
  it("as the only debt: no \"Zero debts\" encouragement", () => {
    const x = computeDashboard(acct({ debts: [{ ...LOAN, openingBalance: null, balance: null }], transactions: [] }));
    expect(x.encouragements.join(" ")).not.toMatch(/Zero debts/);
    expect(x.debt.totalBalance).toBe(0);
    expect(x.notCounted.debts).toEqual(["Birch loan"]);
  });
  it("a typed 0 is paid off, as before", () => {
    const d = acct({ debts: [{ ...LOAN, openingBalance: 0, balance: 0 }] });
    expect(debtPayoff(d.debts[0], d.transactions, d).paidOff).toBe(true);
  });
});

describe("the printed report", () => {
  it("a debt with no balance: \"Amount missing\", not paid off, not in the totals; a goal with no target: no percent; a recurring payment with none: not in the table, named under it", () => {
    const d = acct({ debts: [LOAN, { ...LOAN, id: "d2", name: "Oak loan", openingBalance: null, balance: null }], goals: [BIKE, { ...BIKE, id: "g2", name: "Dove camera", targetAmount: null }], recurring: [RENT, { ...RENT, id: "r2", name: "Gym", amount: null }] });
    const html = buildReportHtml("U", d, computeDashboard(d));
    const at = (name: string) => html.indexOf(name, html.indexOf("<table"));
    const row = (name: string) => html.slice(at(name), html.indexOf("</tr>", at(name)));
    expect(row("Oak loan")).toContain("Amount missing");
    expect(row("Oak loan")).not.toMatch(/paid off|\$0(?![,\d])/);
    expect(row("Dove camera")).toContain("Amount missing");
    expect(row("Dove camera")).not.toMatch(/100%|\d%/);
    expect(html).not.toMatch(/<td>R Gym/);
    expect(html).toContain("Not counted, amount missing: Oak loan.");
    expect(html).toContain("Not counted, amount missing: Gym.");
    expect(html).toContain("Not counted, amount missing: Dove camera.");
  });
});
