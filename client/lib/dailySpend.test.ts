// Plan D (owner, 2026-12-11, in his own words: "as recommended, 'the month' is the budget period; changing the planned
// categories re-splits the bars but never the totals. Build last."). The page he asked for: "the whole month and the
// total in USD that I spend each day to see the trend", with payments like university fees kept apart. The money rule:
// - spending is the shared rule (`spendingEffect`): Needs and Wants, a change-back netted in its own category;
//   Savings, income, transfers and debt payments are not spending here; live rows only;
// - each row at its own day's rate (plan J); a row in a currency with no rate that day is left out and named;
// - a category the person marks as planned goes in the planned figure, every other one in day-to-day;
//   day-to-day + planned = total, to the cent, every day and for the period;
// - the 7-day average is of the bars as shown (day-to-day, or both when planned payments are included), reaching
//   into the period before, never before the account's first entry; none for a day still to come;
// - the pace line: this period's income (the salary and its Income entries: docs/plans/left-per-day-gifts.md) x
//   (Needs % + Wants %), spread evenly over its days; the running total of all spending beside it;
// - "the month" is the budget period, by the payday log, so a later payday or rate change moves no past period.
import { describe, it, expect } from "vitest";
import { dailySpend } from "./dailySpend";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "./localData";
import type { CycleKey } from "./period";

let n = 0;
const tx = (o: Partial<StoredTransaction>): StoredTransaction =>
  ({ id: `d${n++}`, amount: 10, currency: "USD", bucket: "NEEDS", description: "x", date: "2026-11-01", paymentMethod: "cash", createdAt: "2026-11-01T10:00:00.000Z", ...o }) as StoredTransaction;
const NOV = "2026-11" as CycleKey;
const OCT = "2026-10" as CycleKey;
const NOW = new Date("2026-11-10T12:00:00");
const data = (rows: StoredTransaction[], extra: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 3000, transactions: rows, plannedCategories: ["education"], ...extra }) as LocalFinancials;

const ROWS = [
  tx({ category: "groceries", amount: 14, date: "2026-10-28" }), // the period before: only in the 7-day average
  tx({ category: "groceries", amount: 20, date: "2026-11-01" }),
  tx({ category: "dining", bucket: "WANTS", amount: 10, date: "2026-11-01" }),
  tx({ category: "education", amount: 500, date: "2026-11-02", description: "University fees" }), // planned
  tx({ category: "transport", amount: 895_000, currency: "LBP", date: "2026-11-03" }), // $10 at 89,500 on its day
  tx({ bucket: "SAVINGS", amount: 100, date: "2026-11-04" }), // not spending
  tx({ bucket: "INCOME", amount: 3000, date: "2026-11-04" }), // not spending; adds to the budget
  tx({ bucket: "TRANSFER", amount: 50, date: "2026-11-05" }), // not spending
  tx({ category: "groceries", amount: 40, date: "2026-11-05", debtId: "debt1" } as Partial<StoredTransaction>), // a debt payment: not spending here
  tx({ category: "dining", bucket: "TRANSFER", amount: 4, fx: { code: "EUR", amount: 3.7, kind: "back" }, date: "2026-11-06" } as Partial<StoredTransaction>), // change back: -4
  tx({ category: "dining", bucket: "WANTS", amount: 12, date: "2026-11-06" }),
  tx({ category: "groceries", amount: 999, date: "2026-11-07", deletedAt: "2026-11-07T12:00:00.000Z" }), // deleted
  tx({ category: "shopping", bucket: "WANTS", amount: 9, currency: "EUR", date: "2026-11-08", description: "Shoes" }), // no EUR rate: left out
  tx({ category: "groceries", amount: null, date: "2026-11-09" } as Partial<StoredTransaction>), // no amount: not counted
  tx({ category: "groceries", amount: 30, date: "2026-11-12" }), // dated ahead, in this period
];
const day = (r: ReturnType<typeof dailySpend>, iso: string) => r.days.find((d) => d.iso === iso)!;
const cents = (x: number) => Math.round(x * 100);

describe("the daily spend page, plan D", () => {
  const r = dailySpend(data(ROWS), NOV, NOW);

  it("is the budget period, day by day", () => {
    expect(r.days).toHaveLength(30);
    expect(r.days[0].iso).toBe("2026-11-01");
    expect(r.days[29].iso).toBe("2026-11-30");
    expect(r.label).toBe("Nov 2026");
    expect(r.noun).toBe("month");
    expect(r.current).toBe(true);
  });

  it("splits each day into day-to-day and planned: lira at its day's rate, a change-back netted; savings, income, transfers, debt payments, deleted rows out", () => {
    expect(day(r, "2026-11-01")).toMatchObject({ dayToDay: 30, planned: 0, total: 30 });
    expect(day(r, "2026-11-02")).toMatchObject({ dayToDay: 0, planned: 500, total: 500 });
    expect(day(r, "2026-11-03")).toMatchObject({ dayToDay: 10, planned: 0, total: 10 });
    expect(day(r, "2026-11-04")).toMatchObject({ dayToDay: 0, planned: 0, total: 0 });
    expect(day(r, "2026-11-05")).toMatchObject({ dayToDay: 0, planned: 0, total: 0 });
    expect(day(r, "2026-11-06")).toMatchObject({ dayToDay: 8, planned: 0, total: 8 });
    expect(day(r, "2026-11-07").total).toBe(0);
    expect(day(r, "2026-11-12")).toMatchObject({ dayToDay: 30, total: 30 });
  });

  it("the period's line: day-to-day + planned = total", () => {
    expect(r.dayToDay).toBe(78);
    expect(r.planned).toBe(500);
    expect(r.total).toBe(578);
  });

  it("lists each planned payment on its day", () => {
    expect(r.plannedItems).toEqual([{ iso: "2026-11-02", label: "University fees", category: "Education", amount: 500 }]);
    expect(day(r, "2026-11-02").plannedItems).toHaveLength(1);
  });

  it("names a row in a currency with no rate that day, and counts the rows with no amount", () => {
    expect(r.leftOut).toEqual([{ description: "Shoes", currency: "EUR", iso: "2026-11-08" }]);
    expect(r.notCounted).toBe(1);
  });

  it("the 7-day average of day-to-day reaches into the period before, never before the first entry, and stops at today", () => {
    expect(day(r, "2026-11-01").average7).toBe(8.8); // (14 + 30) over the 5 days since 28 Oct
    expect(day(r, "2026-11-03").average7).toBe(7.71); // (14 + 30 + 10) / 7
    expect(day(r, "2026-11-10").average7).toBe(1.14); // 8 / 7
    expect(day(r, "2026-11-11").average7).toBeNull();
  });

  it("with planned payments in the bars, the average includes them; the figures don't change", () => {
    const w = dailySpend(data(ROWS), NOV, NOW, { includePlanned: true });
    expect(day(w, "2026-11-03").average7).toBe(79.14); // (14 + 30 + 500 + 10) / 7
    expect(w.total).toBe(r.total);
    expect(w.days.map((d) => d.total)).toEqual(r.days.map((d) => d.total));
  });

  it("the pace line: income x (Needs + Wants) over the period's days, beside the running total of all spending", () => {
    expect(r.budget).toBe(4800); // (3000 of salary + 3000 logged as Income) x 80% (50/30/20)
    expect(day(r, "2026-11-03")).toMatchObject({ pace: 480, cumulative: 540 });
    expect(day(r, "2026-11-10")).toMatchObject({ pace: 1600, cumulative: 548 });
    expect(day(r, "2026-11-11")).toMatchObject({ pace: null, cumulative: null });
  });

  it("with no salary and no Income entry there is no pace", () => {
    const z = dailySpend(data(ROWS.filter((t) => t.bucket !== "INCOME"), { income: 0 }), NOV, NOW);
    expect(z.budget).toBeNull();
    expect(day(z, "2026-11-03").pace).toBeNull();
    expect(day(z, "2026-11-03").cumulative).toBe(540);
  });

  it("changing the planned categories re-splits the bars but never the totals", () => {
    const none = dailySpend(data(ROWS, { plannedCategories: [] }), NOV, NOW);
    expect(none.planned).toBe(0);
    expect(none.dayToDay).toBe(578);
    expect(none.total).toBe(r.total);
    expect(none.days.map((d) => d.total)).toEqual(r.days.map((d) => d.total));
    const more = dailySpend(data(ROWS, { plannedCategories: ["education", "transport"] }), NOV, NOW);
    expect(more.planned).toBe(510);
    expect(more.total).toBe(r.total);
  });

  it("adds up to the cent, every day and for the period", () => {
    const odd = [0.1, 0.2, 0.005, 1.335, 2.675, 0.015].map((amount, i) => tx({ category: i % 2 ? "education" : "dining", bucket: "WANTS", amount, date: "2026-11-04" }));
    const o = dailySpend(data([...ROWS, ...odd]), NOV, NOW);
    for (const d of o.days) expect(cents(d.total)).toBe(cents(d.dayToDay) + cents(d.planned));
    expect(cents(o.total)).toBe(cents(o.dayToDay) + cents(o.planned));
    expect(cents(o.total)).toBe(o.days.reduce((s, d) => s + cents(d.total), 0));
  });

  it("a past period is whole: every day has its average and running total", () => {
    const p = dailySpend(data(ROWS), OCT, NOW);
    expect(p.current).toBe(false);
    expect(p.days).toHaveLength(31);
    expect(p.total).toBe(14);
    expect(p.days.every((d) => d.cumulative !== null)).toBe(true);
    expect(p.days.filter((d) => d.iso >= "2026-10-28").every((d) => d.average7 !== null)).toBe(true);
    expect(day(p, "2026-10-27").average7).toBeNull(); // before the account's first entry
    expect(p.days[30].cumulative).toBe(14);
  });

  it("past periods don't move: a later payday or a later rate leaves them as they were", () => {
    const rows = [...ROWS, tx({ category: "transport", amount: 895_000, currency: "LBP", date: "2026-10-15" })]; // $10 at 89,500
    const before = dailySpend(data(rows), OCT, NOW);
    const later = data(rows, {
      paydayLog: [{ fromKey: "1970-01", day: 1 }, { fromKey: "2026-12", day: 25 }],
      lbpRate: 100_000, // today's rate is the new one
      lbpRateLog: [{ from: "2026-10-01", value: 89_500 }, { from: "2026-11-20", value: 100_000 }],
    } as Partial<LocalFinancials>);
    const after = dailySpend(later, OCT, NOW);
    expect(before.total).toBe(24);
    expect(after.days.map((d) => d.iso)).toEqual(before.days.map((d) => d.iso));
    expect(after.days.map((d) => d.total)).toEqual(before.days.map((d) => d.total));
  });

  it("follows the payday: a 25th payday's period runs 25th to 24th", () => {
    const p = dailySpend(data(ROWS, { cycleStartDay: 25, paydayLog: [{ fromKey: "1970-01", day: 25 }] } as Partial<LocalFinancials>), NOV, NOW);
    expect(p.days[0].iso).toBe("2026-11-25");
    expect(p.days.at(-1)!.iso).toBe("2026-12-24");
    expect(p.label).toBe("25 Nov – 24 Dec");
  });
});
