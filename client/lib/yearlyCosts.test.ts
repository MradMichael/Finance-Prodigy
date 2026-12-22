// Yearly costs set aside (owner, 21 Dec 2026: "Build everything till the end"; plan docs/plans/yearly-set-aside.md).
import { describe, it, expect } from "vitest";
import { yearlyCosts } from "./yearlyCosts";
import { DEFAULT_DATA, type LocalFinancials, type StoredRecurring, type StoredGoal } from "./localData";

const NOW = new Date("2026-11-10T12:00:00");
let n = 0;
const rec = (o: Partial<StoredRecurring>): StoredRecurring => ({
  id: `r${n++}`, name: "Car registration", emoji: "🚗", amount: 600, currency: "USD", frequency: "yearly",
  bucket: "NEEDS", startDate: "2026-03-15", endDate: null, totalAmount: null, createdAt: "2026-01-01T00:00:00.000Z", ...o,
});
const goal = (o: Partial<StoredGoal>): StoredGoal => ({
  id: `g${n++}`, name: "Car registration", emoji: "🚗", targetAmount: 600, currentAmount: 150, openingAmount: 150,
  currency: "USD", targetDate: "2027-03-15", createdAt: "2026-11-01T00:00:00.000Z", ...o,
});
const data = (recurring: StoredRecurring[], goals: StoredGoal[] = [], extra: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 2000, lbpRate: 89500, recurring, goals, ...extra }) as LocalFinancials;

describe("which bills are listed", () => {
  it("bills every 2 months, quarterly, every 6 months and yearly; not weekly or monthly", () => {
    const r = yearlyCosts(data([
      rec({ name: "A", frequency: "every2months", startDate: "2026-11-20" }),
      rec({ name: "B", frequency: "quarterly", startDate: "2026-10-01" }),
      rec({ name: "C", frequency: "biannually", startDate: "2026-07-01" }),
      rec({ name: "D", frequency: "yearly" }),
      rec({ name: "E", frequency: "monthly" }),
      rec({ name: "F", frequency: "weekly" }),
    ]), NOW);
    expect(r.rows.map((x) => x.name).sort()).toEqual(["A", "B", "C", "D"]);
  });

  it("leaves out a Savings item and one that has ended", () => {
    const r = yearlyCosts(data([
      rec({ name: "Saving", bucket: "SAVINGS" }),
      rec({ name: "Ended", endDate: "2026-06-01" }),
      rec({ name: "Wanted", bucket: "WANTS" }),
    ]), NOW);
    expect(r.rows.map((x) => x.name)).toEqual(["Wanted"]);
  });

  it("a bill with its amount missing is left out of the total and named", () => {
    const r = yearlyCosts(data([rec({ name: "Insurance", amount: null }), rec({})]), NOW);
    expect(r.rows.map((x) => x.name)).toEqual(["Car registration"]);
    expect(r.notCounted).toEqual(["Insurance"]);
  });

  it("soonest due first", () => {
    const r = yearlyCosts(data([
      rec({ name: "Later", startDate: "2026-09-01" }),
      rec({ name: "Sooner", startDate: "2026-01-20" }),
    ]), NOW);
    expect(r.rows.map((x) => x.name)).toEqual(["Sooner", "Later"]);
  });
});

describe("the figures", () => {
  it("spread out: the amount over the months it covers", () => {
    const r = yearlyCosts(data([
      rec({ name: "Y", amount: 600, frequency: "yearly" }),
      rec({ name: "H", amount: 300, frequency: "biannually", startDate: "2026-07-01" }),
      rec({ name: "Q", amount: 90, frequency: "quarterly", startDate: "2026-10-01" }),
      rec({ name: "T", amount: 40, frequency: "every2months", startDate: "2026-11-20" }),
    ]), NOW);
    const by = Object.fromEntries(r.rows.map((x) => [x.name, x.spreadOut]));
    expect(by).toEqual({ Y: 50, H: 50, Q: 30, T: 20 });
    expect(r.monthlyTotal).toBe(150);
  });

  it("the next due date and the whole months left to it, rounded up", () => {
    const [row] = yearlyCosts(data([rec({})]), NOW).rows;
    expect(row.nextDue).toBe("2027-03-15");
    expect(row.monthsLeft).toBe(5); // 125 days
  });

  it("due within a month is one month left, never zero", () => {
    const [row] = yearlyCosts(data([rec({ startDate: "2025-11-12" })]), NOW).rows;
    expect(row.nextDue).toBe("2026-11-12");
    expect(row.monthsLeft).toBe(1);
  });

  it("to be ready on time, with no goal: the whole amount over the months left", () => {
    const [row] = yearlyCosts(data([rec({})]), NOW).rows;
    expect(row.goal).toBeNull();
    expect(row.readyPerMonth).toBe(120); // 600 / 5
  });

  it("a lira bill is in dollars at the current rate", () => {
    const [row] = yearlyCosts(data([rec({ amount: 10740000, currency: "LBP" })]), NOW).rows;
    expect(row.amountUSD).toBe(120);
    expect(row.spreadOut).toBe(10);
  });
});

describe("saving for it as a goal", () => {
  it("a goal with the bill's name and next due date counts: its progress, and what's left to put aside", () => {
    const [row] = yearlyCosts(data([rec({})], [goal({})]), NOW).rows;
    expect(row.goal).toMatchObject({ savedUSD: 150, pct: 25 });
    expect(row.readyPerMonth).toBe(90); // (600 - 150) / 5
  });

  it("another name or date doesn't count", () => {
    expect(yearlyCosts(data([rec({})], [goal({ name: "Car" })]), NOW).rows[0].goal).toBeNull();
    expect(yearlyCosts(data([rec({})], [goal({ targetDate: "2026-03-15" })]), NOW).rows[0].goal).toBeNull();
  });

  it("a reached or paused goal doesn't count", () => {
    expect(yearlyCosts(data([rec({})], [goal({ achievedAt: "2026-11-05T00:00:00.000Z" })]), NOW).rows[0].goal).toBeNull();
    expect(yearlyCosts(data([rec({})], [goal({ pausedAt: "2026-11-05T00:00:00.000Z" })]), NOW).rows[0].goal).toBeNull();
  });

  it("a goal holding more than the bill: nothing left to put aside, and 100%", () => {
    const [row] = yearlyCosts(data([rec({})], [goal({ openingAmount: 700, currentAmount: 700 })]), NOW).rows;
    expect(row.readyPerMonth).toBe(0);
    expect(row.goal!.pct).toBe(100);
  });
});
