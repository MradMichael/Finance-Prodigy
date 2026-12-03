// TODO 152, PR B3a (owner, 2026-12-03: the revised B3 plan, approved). An entry whose amount is missing is left out of every
// figure (PR B, M6); B2 named it under a debt and the safety net. B3a names it under the other figures it's left out of, in
// the same words ("Not counted, amount missing: Gum (01/12/2026)."): a goal's saved figure, a tracked balance's expected
// one, this month's figures (M1: any type, dated in the cycle), a trip and foreign cash. A goal is never achieved, nor 100%,
// while an entry feeding it is left out (the owner's item 1), by the one rule (goalAchievement), the monthly report too.
// N5: a month marked incomplete is never the base of a comparison; the last complete month is, named; none when there's
// none, nor while this month's own figure leaves something out (C1). Nothing writes the mark until B3b: these read it.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { computeDashboard } from "./computeDashboard";
import { DEFAULT_DATA, goalAchievement, goalPercent, type LocalFinancials } from "./localData";
import { buildMonthlyReport } from "./monthlyReport";
import { buildReportHtml } from "./printReport";
import { asCalendarKey, asCycleKey } from "./period";
import {
  goalEntriesLeftOut, walletEntriesLeftOut, cyclesEntriesLeftOut, tripEntriesLeftOut, foreignEntriesLeftOut, holdingsEntriesLeftOut,
} from "./missingEntries";

const NOW = new Date("2026-12-04T10:00:00");
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });

const AT = "2026-11-20T09:00:00.000Z";
const tx = (o: object) => ({ currency: "USD", bucket: "NEEDS", paymentMethod: "card", cardId: "c9", createdAt: AT, updatedAt: AT, ...o });
/** At its target by its opening alone. */
const CAR = { id: "g1", name: "Car fund", emoji: "🚗", targetAmount: 1000, openingAmount: 1000, currentAmount: 1000, currency: "USD", targetDate: "2027-06-01", createdAt: AT };
/** A contribution to Car fund whose amount is missing. */
const TOPUP = tx({ id: "x1", amount: null, bucket: "SAVINGS", description: "Top-up", date: "2026-12-02", goalId: "g1" });
/** Cash, tracked from 1 November. */
const WALLET = { id: "b1", name: "Wallet", paymentMethod: "cash", startingBalance: 200, startingDate: "2026-11-01", startingAt: "2026-11-01T08:00:00.000Z", currency: "USD", createdAt: AT };
/** Paid in cash, amount missing: moves Wallet. */
const SNACK = tx({ id: "x2", amount: null, description: "Snack", date: "2026-12-03", paymentMethod: "cash", cardId: undefined });
/** Paid in cash before Wallet's start: not Wallet's. */
const OLD = tx({ id: "x3", amount: null, description: "Old", date: "2026-10-20", paymentMethod: "cash", cardId: undefined });
/** Last month's, by card. */
const TEA = tx({ id: "x4", amount: null, description: "Tea", date: "2026-11-20" });
const TRIP = { id: "t1", name: "Rome", startDate: "2026-12-01", endDate: "2026-12-10", budgetUSD: 500, createdAt: AT, updatedAt: AT };
/** On the trip, amount missing. */
const TAXI = tx({ id: "x5", amount: null, bucket: "WANTS", description: "Taxi", date: "2026-12-05", tripId: "t1" });
/** A euro spend on the trip, amount missing. */
const MUSEUM = { id: "f1", kind: "spend", code: "EUR", amount: null, date: "2026-12-06", description: "Museum", tripId: "t1", createdAt: AT, updatedAt: AT };
const EUROS = { id: "f2", kind: "in", code: "EUR", amount: 100, date: "2026-12-01", description: "Had", createdAt: AT, updatedAt: AT };
const acct = (o: object = {}) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, recurringModelNoticeSeen: true, ...o }) as unknown as LocalFinancials;
const line = (...names: string[]) => `Not counted, amount missing: ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`}.`;

describe("1. a goal's saved figure", () => {
  it("its live entries whose amount is missing; up to a day when one is given", () => {
    const d = acct({ goals: [CAR], transactions: [TOPUP, { ...TOPUP, id: "x6", goalId: "g2" }, { ...TOPUP, id: "x7", deletedAt: AT }, { ...TOPUP, id: "x8", amount: 0 }] });
    expect(goalEntriesLeftOut("g1", d)).toEqual(["Top-up (02/12/2026)"]);
    expect(goalEntriesLeftOut("g1", d, "2026-12-01")).toEqual([]);
    expect(goalEntriesLeftOut("g1", d, "2026-12-02")).toEqual(["Top-up (02/12/2026)"]);
  });
  it("at its target, it isn't achieved while one is left out, and reads 99%", () => {
    const d = acct({ goals: [CAR], transactions: [TOPUP] });
    expect(goalAchievement(CAR as never, d)).toEqual({ achieved: false, on: null });
    expect(goalPercent(1000, 1000, false)).toBe(99);
    const dash = computeDashboard(d);
    expect(dash.goals[0].achieved).toBe(false);
    expect(dash.goals[0].projection.pctComplete).toBe(99);
    expect(dash.goals[0].leftOut).toEqual(["Top-up (02/12/2026)"]);
  });
  it("a typed 0 counts: achieved, 100%", () => {
    const d = acct({ goals: [CAR], transactions: [{ ...TOPUP, amount: 0 }] });
    expect(goalAchievement(CAR as never, d).achieved).toBe(true);
    expect(computeDashboard(d).goals[0].projection.pctComplete).toBe(100);
    expect(computeDashboard(d).goals[0].leftOut).toEqual([]);
  });
  it("a target of 0: not achieved while one is left out, 99% (never a percent of nothing)", () => {
    const zero = { ...CAR, targetAmount: 0, openingAmount: 0, currentAmount: 0 };
    expect(goalAchievement(zero as never, acct({ goals: [zero], transactions: [TOPUP] })).achieved).toBe(false);
    expect(goalPercent(0, 0, false)).toBe(99);
    expect(goalPercent(50, 0, false)).toBe(99);
    expect(goalAchievement(zero as never, acct({ goals: [zero] })).achieved).toBe(true);
  });
  it("as of a day: an entry dated after it is no reason, and its rows after it aren't counted", () => {
    const d = acct({ goals: [{ ...CAR, openingAmount: 400 }], transactions: [tx({ id: "x9", amount: 600, bucket: "SAVINGS", description: "Big", date: "2026-11-10", goalId: "g1" }), TOPUP] });
    const g = d.goals[0];
    expect(goalAchievement(g, d)).toEqual({ achieved: false, on: null });
    expect(goalAchievement(g, d, "2026-11-30")).toEqual({ achieved: true, on: "2026-11-10" });
    expect(goalAchievement(g, d, "2026-11-09")).toEqual({ achieved: false, on: null });
  });
  it("stamped achieved before, with an entry now left out: the stamp is kept, the goal isn't achieved; fixed, it's dated as before", () => {
    const stamped = { ...CAR, achievedAt: "2026-11-15" };
    const d = acct({ goals: [stamped], transactions: [TOPUP] });
    expect(goalAchievement(stamped as never, d)).toEqual({ achieved: false, on: null });
    expect(d.goals[0].achievedAt).toBe("2026-11-15");
    // Fixed (a figure): no crossing row (the opening met it), so the kept stamp dates it.
    expect(goalAchievement(stamped as never, acct({ goals: [stamped], transactions: [{ ...TOPUP, amount: 25 }] }))).toEqual({ achieved: true, on: "2026-11-15" });
    // Fixed, with a crossing row: the latest crossing that still stands (G3: today's rule) dates it.
    const below = { ...stamped, openingAmount: 900 };
    expect(goalAchievement(below as never, acct({ goals: [below], transactions: [{ ...TOPUP, amount: 100 }] }))).toEqual({ achieved: true, on: "2026-12-02" });
  });
  it("named under Goals, the plan, holdings and net worth; not for a goal whose saved figure is missing (it's named itself)", () => {
    const dash = computeDashboard(acct({ goals: [CAR, { ...CAR, id: "g2", name: "Boat", openingAmount: null, currentAmount: null }], transactions: [TOPUP, { ...TOPUP, id: "x6", description: "Oar", goalId: "g2" }] }));
    expect(dash.notCounted.goals).toEqual(["Boat", "Top-up (02/12/2026)"]);
    expect(dash.notCounted.plan).toContain("Top-up (02/12/2026)");
    expect(dash.notCounted.plan).not.toContain("Oar (02/12/2026)");
    expect(dash.notCounted.holdings).toEqual(["Boat", "Top-up (02/12/2026)"]);
    expect(dash.notCounted.netWorthEntries).toEqual(["Top-up (02/12/2026)"]);
    expect(holdingsEntriesLeftOut(acct({ goals: [CAR], transactions: [TOPUP] }))).toEqual(["Top-up (02/12/2026)"]);
  });
});

describe("2. a tracked balance's expected figure", () => {
  it("the entries that move it (its payment method, after its start); up to a day when one is given", () => {
    const d = acct({ trackedBalances: [WALLET], transactions: [SNACK, OLD, TEA, { ...SNACK, id: "x6", deletedAt: AT }] });
    expect(walletEntriesLeftOut(WALLET as never, d)).toEqual(["Snack (03/12/2026)"]);
    expect(walletEntriesLeftOut(WALLET as never, d, "2026-11-30")).toEqual([]);
  });
  it("named by its id, and under net worth and holdings; a balance with no starting figure is named itself", () => {
    const dash = computeDashboard(acct({ trackedBalances: [WALLET, { ...WALLET, id: "b2", name: "Purse", paymentMethod: "card", cardId: "c9", startingBalance: null }], transactions: [SNACK, TEA] }));
    expect(dash.notCounted.walletEntries).toEqual({ b1: ["Snack (03/12/2026)"] });
    expect(dash.notCounted.netWorthEntries).toEqual(["Snack (03/12/2026)"]);
    expect(dash.notCounted.holdings).toEqual(["Purse", "Snack (03/12/2026)"]);
  });
  it("an entry on a goal and on Wallet is named once under net worth", () => {
    const both = { ...TOPUP, paymentMethod: "cash", cardId: undefined };
    const dash = computeDashboard(acct({ goals: [CAR], trackedBalances: [WALLET], transactions: [both] }));
    expect(dash.notCounted.netWorthEntries).toEqual(["Top-up (02/12/2026)"]);
  });
});

describe("3. the month (M1)", () => {
  it("any type, dated in the cycles given", () => {
    const d = acct({ transactions: [SNACK, TEA, TOPUP, OLD, { ...TEA, id: "x6", amount: 5 }] });
    expect(cyclesEntriesLeftOut(d, [asCycleKey("2026-12")], 1)).toEqual(["Snack (03/12/2026)", "Top-up (02/12/2026)"]);
    expect(cyclesEntriesLeftOut(d, [asCycleKey("2026-11"), asCycleKey("2026-12")], 1)).toEqual(["Snack (03/12/2026)", "Tea (20/11/2026)", "Top-up (02/12/2026)"]);
  });
  it("the dashboard: this cycle's, and the six the cash-flow chart covers", () => {
    const dash = computeDashboard(acct({ transactions: [SNACK, TEA, OLD, tx({ id: "x6", amount: null, description: "Ancient", date: "2026-01-05" })] }));
    expect(dash.notCounted.month).toEqual(["Snack (03/12/2026)"]);
    expect(dash.notCounted.sixMonths).toEqual(["Snack (03/12/2026)", "Tea (20/11/2026)", "Old (20/10/2026)"]);
  });
  it("the monthly report: its own cycle's entries; a goal at its target with one left out by then reads 99%", () => {
    const d = acct({ goals: [{ ...CAR, createdAt: "2026-10-01T00:00:00.000Z" }], transactions: [SNACK, TEA, { ...TOPUP, date: "2026-11-25" }] });
    const nov = buildMonthlyReport(d, asCycleKey("2026-11"), NOW);
    expect(nov.leftOut).toEqual(["Tea (20/11/2026)", "Top-up (25/11/2026)"]);
    expect(nov.goals[0].percent).toBe(99);
    // October: the entry is dated after its end, so October's figure was complete and met.
    const oct = buildMonthlyReport(d, asCycleKey("2026-10"), NOW);
    expect(oct.leftOut).toEqual([]);
    expect(oct.goals[0].percent).toBe(100);
    expect(oct.goals[0].leftOut).toEqual([]);
    expect(nov.goals[0].leftOut).toEqual(["Top-up (25/11/2026)"]);
  });
  it("the period's last day: an entry dated the next period's first day isn't the period's", () => {
    const d = acct({ goals: [{ ...CAR, createdAt: "2026-10-01T00:00:00.000Z" }], transactions: [{ ...TOPUP, date: "2026-11-01" }] });
    const oct = buildMonthlyReport(d, asCycleKey("2026-10"), NOW);
    expect(oct.goals[0]).toMatchObject({ percent: 100, leftOut: [] });
    expect(buildMonthlyReport(d, asCycleKey("2026-11"), NOW).goals[0]).toMatchObject({ percent: 99, leftOut: ["Top-up (01/11/2026)"] });
  });
  it("the printed report: under This month and the budget, and under the goals", () => {
    const d = acct({ goals: [CAR], transactions: [SNACK, TOPUP] });
    const html = buildReportHtml("U One", d, computeDashboard(d));
    expect(html.split(line("Snack (03/12/2026)", "Top-up (02/12/2026)")).length - 1).toBe(2);
    expect(html).toContain(line("Top-up (02/12/2026)"));
  });
});

describe("4. a trip and foreign cash", () => {
  it("a trip: its entries and its foreign-cash spends whose amount is missing", () => {
    const d = acct({ trips: [TRIP], transactions: [TAXI, SNACK], foreignEntries: [MUSEUM, EUROS] });
    expect(tripEntriesLeftOut(d, TRIP as never)).toEqual(["Taxi (05/12/2026)", "Museum (06/12/2026)"]);
  });
  it("a currency: its entries whose amount is missing, that currency's only", () => {
    const d = acct({ foreignEntries: [MUSEUM, EUROS, { ...MUSEUM, id: "f3", code: "GBP", description: "Tube" }] });
    expect(foreignEntriesLeftOut(d, "EUR")).toEqual(["Museum (06/12/2026)"]);
    expect(foreignEntriesLeftOut(d, "GBP")).toEqual(["Tube (06/12/2026)"]);
  });
});

describe("N5: a comparison's base is the last complete month, named; none when there's none, nor while this month leaves one out", () => {
  const LOAN = { id: "d1", name: "Loan", balance: 10000, openingBalance: 10000, apr: 10, minPayment: 100, currency: "USD", createdAt: AT };
  const advice = (o: object) => computeDashboard(acct({ debts: [LOAN], ...o })).netWorth.suggestions[0];
  const M = (ym: string, value: number, leftOut?: string[]) => ({ ym: asCalendarKey(ym), value, ...(leftOut ? { leftOut } : {}) });
  it("last month complete: as today", () => {
    expect(advice({ netWorthHistory: [M("2026-11", -12000)] })).toBe("You're climbing: your net worth is higher than last month.");
  });
  it("last month marked: compared with October, named", () => {
    expect(advice({ netWorthHistory: [M("2026-10", -12000), M("2026-11", -20000, ["Gum (01/11/2026)"])] })).toBe("You're climbing: your net worth is higher than in October.");
    // Down on October (though up on the marked November): no claim.
    expect(advice({ netWorthHistory: [M("2026-10", -8000), M("2026-11", -20000, ["Gum (01/11/2026)"])] })).toBe("Every month you owe a little less brings zero closer.");
  });
  it("a base in another year names it", () => {
    expect(advice({ netWorthHistory: [M("2025-10", -12000)] })).toBe("You're climbing: your net worth is higher than in October 2025.");
  });
  it("no complete month: no comparison", () => {
    expect(advice({ netWorthHistory: [M("2026-11", -20000, ["Gum (01/11/2026)"])] })).toBe("Every month you owe a little less brings zero closer.");
    expect(advice({ netWorthHistory: [{ ym: asCalendarKey("2026-11"), value: null }] })).toBe("Every month you owe a little less brings zero closer.");
  });
  it("C1: this month's figure leaves an entry out: no comparison", () => {
    const w = acct({ debts: [LOAN], trackedBalances: [WALLET], transactions: [SNACK], netWorthHistory: [M("2026-11", -20000)] });
    expect(computeDashboard(w).netWorth.suggestions[0]).toBe("Every month you owe a little less brings zero closer.");
    expect(computeDashboard(w).netWorthBase).toMatchObject({ incomplete: true });
  });
  it("closing the gap: the deficit's sentence names its month too", () => {
    const L = { ...LOAN, balance: 3000, openingBalance: 3000 };
    const s = (h: object[]) => computeDashboard(acct({ debts: [L], netWorthHistory: h })).netWorth.suggestions[2];
    expect(s([M("2026-11", -4000)])).toBe("You've cut the deficit since last month. This is the home stretch, not the starting line.");
    expect(s([M("2026-09", -4000), M("2026-11", -9000, ["Gum (01/11/2026)"])])).toBe("You've cut the deficit since September. This is the home stretch, not the starting line.");
  });
  it("Journey's base: the earliest complete month, and whether it's the first tracked one", () => {
    const base = (h: object[]) => computeDashboard(acct({ netWorthHistory: h })).netWorthBase;
    expect(base([M("2026-09", 100), M("2026-11", 300)])).toEqual({ latest: { ym: "2026-11", value: 300 }, earliest: { ym: "2026-09", value: 100, firstTracked: true }, incomplete: false });
    expect(base([M("2026-08", 50, ["Gum (01/08/2026)"]), M("2026-09", 100)])).toEqual({ latest: { ym: "2026-09", value: 100 }, earliest: { ym: "2026-09", value: 100, firstTracked: false }, incomplete: false });
    expect(base([{ ym: "2026-08", value: null }, M("2026-09", 100)]).earliest).toEqual({ ym: "2026-09", value: 100, firstTracked: false });
    // This month's own row is no base.
    expect(base([M("2026-12", 100)])).toEqual({ latest: null, earliest: null, incomplete: false });
  });
});
