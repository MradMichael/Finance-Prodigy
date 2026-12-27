// Can I afford it? (owner, 21 Dec 2026: "Build everything till the end"; plan docs/plans/can-i-afford-it.md).
// The figures behind the screen's one sentence, for one payment and for every month.
import { describe, it, expect } from "vitest";
import { checkAffordability, usualMonthLeft, usualMonthKept, billsDueBefore, type AffordInputs } from "./affordability";

const base: AffordInputs = {
  priceUSD: 100,
  kind: "once",
  income: 2000,
  leftThisCycle: 600,
  billsStillDue: 0,
  debtsStillDue: 0,
  monthlySavings: 400,
  usualMonthLeft: 300,
  usualFromThisCycle: false,
  safetyNet: { balance: 3000, targetAmount: 6000, targetMonths: 6 },
  goalsActive: 2,
};
const check = (o: Partial<AffordInputs>) => checkAffordability({ ...base, ...o });

describe("one payment", () => {
  it("what's free this cycle is after the debt payments still due (docs/plans/debt-minimums-due.md)", () => {
    const r = check({ priceUSD: 350, billsStillDue: 100, debtsStillDue: 200 });
    expect(r.free).toBe(300);
    expect(r.verdict).toBe("save_first");
    expect(r.shortBy).toBe(50);
  });

  it("fits when the price is at most what's free this cycle", () => {
    const r = check({ priceUSD: 450, billsStillDue: 100 });
    expect(r.verdict).toBe("fits");
    expect(r.free).toBe(500);
    expect(r.leftAfter).toBe(50);
    expect(r.shortBy).toBe(0);
  });

  it("counts the bills still due before the cycle ends", () => {
    const r = check({ priceUSD: 550, billsStillDue: 100 });
    expect(r.verdict).toBe("save_first");
    expect(r.free).toBe(500);
    expect(r.shortBy).toBe(50);
  });

  it("an exact fit is a fit", () => {
    expect(check({ priceUSD: 600 }).verdict).toBe("fits");
  });

  // Fix 4 of the ESSA deep dive (owner, 24 Dec 2026: "Continue the improvement"): the months count what you're short
  // by, not the whole price, since what's free this cycle already pays part of it.
  it("not fitting, it takes what you're short by over your monthly savings, rounded up, in months", () => {
    const r = check({ priceUSD: 1300, leftThisCycle: 200 });
    expect(r.verdict).toBe("save_first");
    expect(r.shortBy).toBe(1100);
    expect(r.monthsToSave).toBe(3); // 1100 / 400 = 2.75 (the whole price would say 4)
    expect(r.goalsMoveBack).toBe(true);
  });

  it("with nothing free this cycle, what you're short by is the whole price", () => {
    expect(check({ priceUSD: 1300, leftThisCycle: -50 }).monthsToSave).toBe(4); // 1300 / 400 = 3.25
  });

  it("short by a few dollars is still one month", () => {
    expect(check({ priceUSD: 610 }).monthsToSave).toBe(1); // short by 10
  });

  it("with no goals, nothing is said about goals moving back", () => {
    expect(check({ priceUSD: 1300, leftThisCycle: 200, goalsActive: 0 }).goalsMoveBack).toBe(false);
  });

  it("not fitting and nothing saved each month is no plan", () => {
    const r = check({ priceUSD: 1300, leftThisCycle: 200, monthlySavings: 0 });
    expect(r.verdict).toBe("no_plan");
    expect(r.monthsToSave).toBeNull();
    expect(r.goalsMoveBack).toBe(false);
  });

  it("a cycle already past its income has nothing free, and the whole price is short", () => {
    const r = check({ priceUSD: 100, leftThisCycle: -250 });
    expect(r.free).toBe(-250);
    expect(r.verdict).toBe("save_first");
    expect(r.shortBy).toBe(100);
  });

  it("the safety net: months of essentials now and after, and whether it holds the price", () => {
    const r = check({ priceUSD: 1000 });
    expect(r.safetyNet).toEqual({ monthsNow: 3, monthsAfter: 2, holdsIt: true });
  });

  it("a safety net smaller than the price doesn't hold it, and never shows below zero", () => {
    expect(check({ priceUSD: 5000 }).safetyNet).toEqual({ monthsNow: 3, monthsAfter: 0, holdsIt: false });
  });

  it("no safety net target: no safety net lines", () => {
    expect(check({ safetyNet: { balance: 500, targetAmount: 0, targetMonths: 0 } }).safetyNet).toBeNull();
  });

  it("no income: no verdict", () => {
    expect(check({ income: 0 }).verdict).toBe("no_income");
  });

  it("a price of zero or less, or not a number, has no verdict", () => {
    expect(check({ priceUSD: 0 }).verdict).toBe("no_price");
    expect(check({ priceUSD: -5 }).verdict).toBe("no_price");
    expect(check({ priceUSD: NaN }).verdict).toBe("no_price");
  });
});

describe("every month", () => {
  it("fits when your usual month leaves at least the price", () => {
    const r = check({ kind: "monthly", priceUSD: 120 });
    expect(r.verdict).toBe("fits");
    expect(r.leftAfter).toBe(180);
    expect(r.perYear).toBe(1440);
    expect(r.shareOfIncomePct).toBe(6);
  });

  it("only by saving less, when the gap is at most your monthly savings", () => {
    const r = check({ kind: "monthly", priceUSD: 500 });
    expect(r.verdict).toBe("save_less");
    expect(r.shortBy).toBe(200);
    expect(r.savingsAfter).toBe(200);
  });

  it("doesn't fit when the gap is more than your monthly savings", () => {
    const r = check({ kind: "monthly", priceUSD: 900 });
    expect(r.verdict).toBe("doesnt_fit");
    expect(r.shortBy).toBe(600);
    expect(r.shortAfterSavings).toBe(200);
  });

  it("a usual month already past its income: the whole price is the gap", () => {
    const r = check({ kind: "monthly", priceUSD: 100, usualMonthLeft: -50 });
    expect(r.verdict).toBe("save_less");
    expect(r.shortBy).toBe(100);
  });

  it("no safety net lines for a monthly cost", () => {
    expect(check({ kind: "monthly" }).safetyNet).toBeNull();
  });
});

describe("what a usual month adds to net worth (docs/plans/four-from-the-audit.md, 2)", () => {
  const trend = (rows: [number, number, number][]) => rows.map(([income, spend, savingsContrib], i) => ({ ymKey: 202601 + i, income, spend, savingsContrib }));

  it("income less Needs and Wants, saving put back, over the last three finished cycles with income", () => {
    // spend holds saving; the last row is this cycle, just after payday
    const r = usualMonthKept(trend([[2000, 2000, 0], [2000, 1800, 300], [0, 0, 0], [2000, 1900, 400], [2000, 1700, 200], [2000, 0, 0]]));
    expect(r).toEqual({ kept: 500, cycles: [202602, 202604, 202605] }); // (500 + 500 + 500) / 3
  });

  it("a month that spent more than it earned brings it down", () => {
    expect(usualMonthKept(trend([[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [2000, 2300, 0], [2000, 0, 0]]))).toEqual({ kept: -300, cycles: [202605] });
  });

  it("no finished cycle: nothing to go by", () => {
    expect(usualMonthKept(trend([[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [2000, 100, 0]]))).toBeNull();
  });
});

describe("your usual month", () => {
  const trend = (rows: [number, number][]) => rows.map(([income, spend], i) => ({ ymKey: 202601 + i, income, spend, savingsContrib: 0 }));

  it("averages income minus spending and saving over the last three finished cycles with income", () => {
    // the last row is this cycle and is left out
    const r = usualMonthLeft(trend([[2000, 1000], [2000, 1800], [0, 0], [2000, 1700], [2000, 1600], [2000, 100]]), 999);
    expect(r).toEqual({ left: 300, fromThisCycle: false }); // (200 + 300 + 400) / 3
  });

  it("fewer than three finished cycles: the ones there are", () => {
    expect(usualMonthLeft(trend([[0, 0], [0, 0], [0, 0], [0, 0], [2000, 1500], [2000, 0]]), 999)).toEqual({ left: 500, fromThisCycle: false });
  });

  it("none finished yet: this cycle's figure, named as such", () => {
    expect(usualMonthLeft(trend([[0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [2000, 0]]), 750)).toEqual({ left: 750, fromThisCycle: true });
  });
});

describe("bills still due this cycle", () => {
  const toUSD = (amt: number, cur: string) => (cur === "LBP" ? amt / 89500 : amt);
  it("adds the renewals dated before the cycle's end, overdue ones too, converted to dollars", () => {
    const rows = [
      { amount: 100, currency: "USD", dueDate: "2026-12-20" },
      { amount: 895000, currency: "LBP", dueDate: "2026-12-25" },
      { amount: 50, currency: "USD", dueDate: "2026-12-26" },
    ];
    expect(billsDueBefore(rows, "2026-12-26", toUSD)).toBe(110);
  });
});

describe("affordInputsFor: the figures the screen and the wishlist share", () => {
  it("takes this cycle's left-over, the bills due before the next payday, savings, the safety net and active goals", async () => {
    const { affordInputsFor } = await import("./affordability");
    const { DEFAULT_DATA } = await import("./localData");
    const { computeDashboard } = await import("./computeDashboard");
    const d = {
      ...DEFAULT_DATA, income: 2000,
      recurring: [{ id: "r1", name: "Rent", emoji: "🏠", amount: 600, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: "2026-01-20", endDate: null, totalAmount: null, createdAt: "2026-01-01T00:00:00.000Z" }],
    } as unknown as import("./localData").LocalFinancials;
    const dash = computeDashboard(d);
    const i = affordInputsFor(d, dash, 100, "once");
    expect(i.priceUSD).toBe(100);
    expect(i.kind).toBe("once");
    expect(i.income).toBe(2000);
    expect(i.monthlySavings).toBe(Math.max(0, dash.budgetTargets.savings));
    expect(i.safetyNet.targetMonths).toBe(dash.emergencyFund.targetMonths);
    expect(i.goalsActive).toBe(0);
    expect(i.billsStillDue).toBeGreaterThanOrEqual(0);
    expect(i.debtsStillDue).toBe(0);
  });
});
