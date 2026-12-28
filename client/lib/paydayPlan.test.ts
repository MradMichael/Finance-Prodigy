// Payday plan (owner, 22 Dec 2026: "Build Payday plan"; plan docs/plans/payday-plan.md).
import { describe, it, expect } from "vitest";
import { paydayPlan, type PaydayPlanInputs } from "./paydayPlan";

const base: PaydayPlanInputs = {
  income: 2000,
  spentSoFar: 0,
  savingsTarget: 400,
  savedSoFar: 0,
  bills: [
    { id: "r1", name: "Rent", amountUSD: 600, dueDate: "2026-12-28" },
    { id: "r2", name: "Internet", amountUSD: 30, dueDate: "2026-12-30" },
    { id: "r3", name: "Generator", amountUSD: 70, dueDate: "2027-01-02" },
    { id: "r4", name: "Gym", amountUSD: 40, dueDate: "2027-01-05" },
  ],
  debts: [],
  dayOfCycle: 0,
  daysLeft: 31,
};
const plan = (o: Partial<PaydayPlanInputs> = {}) => paydayPlan({ ...base, ...o });

describe("the payday plan", () => {
  it("salary, bills still due, still to save, and what's left to spend, a day", () => {
    const p = plan();
    expect(p.show).toBe(true);
    expect(p.billsStillDue).toBe(740);
    expect(p.stillToSave).toBe(400);
    expect(p.leftToSpend).toBe(860); // 2000 - 740 - 400
    expect(p.perDay).toBe(27.74); // 860 / 31
    expect(p.short).toBe(0);
  });

  it("names the first three bills, soonest first, and counts the rest", () => {
    const p = plan({ bills: [...base.bills].reverse() });
    expect(p.billsNamed.map((b) => b.name)).toEqual(["Rent", "Internet", "Generator"]);
    expect(p.billsMore).toBe(1);
  });

  it("names a weekly bill once, with how many times it's due, and counts bills in the rest, not dates", () => {
    const gym = (dueDate: string) => ({ id: "r4", name: "Gym", amountUSD: 10, dueDate });
    const p = plan({ bills: [gym("2026-12-27"), gym("2027-01-03"), gym("2027-01-10"), ...base.bills.slice(0, 3)] });
    expect(p.billsNamed).toEqual([{ name: "Gym", times: 3 }, { name: "Rent", times: 1 }, { name: "Internet", times: 1 }]);
    expect(p.billsMore).toBe(1); // Generator
    expect(p.billsStillDue).toBe(730); // every date still counts
  });

  // docs/plans/every-unpaid-date.md
  it("says how many of a bill's payments are overdue", () => {
    const rent = (dueDate: string, overdue: boolean) => ({ id: "r1", name: "Rent", amountUSD: 600, dueDate, overdue });
    const p = plan({ bills: [rent("2026-10-05", true), rent("2026-11-05", true), rent("2026-12-28", false), base.bills[1]] });
    expect(p.billsNamed).toEqual([{ name: "Rent", times: 3, overdue: 2 }, { name: "Internet", times: 1 }]);
    expect(p.billsStillDue).toBe(1830);
  });

  it("two different bills with one name stay two", () => {
    const p = plan({ bills: [{ id: "a", name: "Phone", amountUSD: 20, dueDate: "2026-12-28" }, { id: "b", name: "Phone", amountUSD: 15, dueDate: "2026-12-29" }] });
    expect(p.billsNamed).toEqual([{ name: "Phone", times: 1 }, { name: "Phone", times: 1 }]);
  });

  it("takes off what's spent and saved so far, a few days in", () => {
    const p = plan({ dayOfCycle: 3, daysLeft: 28, spentSoFar: 150, savedSoFar: 100 });
    expect(p.savedSoFar).toBe(100);
    expect(p.stillToSave).toBe(300);
    expect(p.leftToSpend).toBe(710); // 2000 - 150 - 100 - 740 - 300
    expect(p.perDay).toBe(25.36);
  });

  it("saving toward the target leaves what's left to spend as it was: the plan had set that money aside", () => {
    for (const savedSoFar of [0, 100, 399.5, 400]) expect(plan({ savedSoFar }).leftToSpend).toBe(860);
  });

  it("saved more than the target: nothing still to save, never below 0, and the extra comes off what's left to spend", () => {
    const p = plan({ savedSoFar: 500 });
    expect(p.stillToSave).toBe(0);
    expect(p.leftToSpend).toBe(760); // 2000 - 500 - 740
  });

  it("short of money after saving: the money saved counts in how much", () => {
    const p = plan({ income: 1000, savedSoFar: 400 });
    expect(p.short).toBe(140); // 1000 - 400 - 740
    expect(p.perDay).toBeNull();
  });

  // docs/plans/payday-plan-savings-bill.md
  const saving = (amountUSD: number) => ({ id: "s1", name: "Savings plan", amountUSD, dueDate: "2027-01-10", saves: true });

  it("a Savings bill still due counts toward the target, so it's set aside once", () => {
    const p = plan({ bills: [...base.bills, saving(150)] });
    expect(p.billsStillDue).toBe(890); // 740 + 150
    expect(p.stillToSave).toBe(250); // 400 - 150
    expect(p.leftToSpend).toBe(860); // as with no Savings bill
  });

  it("paying that bill leaves what's left to spend as it was", () => {
    const due = plan({ bills: [...base.bills, saving(150)] });
    const paid = plan({ savedSoFar: 150 });
    expect(due.leftToSpend).toBe(paid.leftToSpend);
  });

  it("a Savings bill past the target: nothing more to save, and the extra comes off what's left to spend", () => {
    const p = plan({ bills: [...base.bills, saving(500)] });
    expect(p.stillToSave).toBe(0);
    expect(p.leftToSpend).toBe(760); // 2000 - 740 - 500
  });

  it("short of money: how much, and no figure a day", () => {
    const p = plan({ income: 1000 });
    expect(p.leftToSpend).toBe(-140);
    expect(p.short).toBe(140);
    expect(p.perDay).toBeNull();
  });

  it("takes off the debt payments still due, names the first three and counts the rest (docs/plans/debt-minimums-due.md)", () => {
    const owed = (id: string, amountUSD: number) => ({ id, name: `Debt ${id}`, amountUSD });
    const p = plan({ debts: [owed("a", 100), owed("b", 60), owed("c", 30), owed("d", 10)] });
    expect(p.debtsStillDue).toBe(200);
    expect(p.leftToSpend).toBe(660); // 2000 - 740 - 200 - 400
    expect(p.debtsNamed).toEqual(["Debt a", "Debt b", "Debt c"]);
    expect(p.debtsMore).toBe(1);
    expect(plan().debtsStillDue).toBe(0);
  });

  it("shown for the first seven days of the cycle only", () => {
    expect(plan({ dayOfCycle: 6 }).show).toBe(true);
    expect(plan({ dayOfCycle: 7 }).show).toBe(false);
  });

  it("no income: not shown", () => {
    expect(plan({ income: 0 }).show).toBe(false);
  });
});
