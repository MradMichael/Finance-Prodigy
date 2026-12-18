// The Day by day calendar (owner, 2026-12-14: "The day by day is awful not user friendly at all and I wanted to know
// the number of each day maybe be in squares"; mockup approved the same day with "Build it"). One square per day of
// the budget period, weeks from Monday, each with what was spent that day; tap a day for its entries. On top, what
// was spent so far and what is left to spend per day. The figures come from dailySpend (lib/dailySpend.ts).
import { describe, it, expect } from "vitest";
import { dailySpend, calendarOf, leftPerDay, shortMoney } from "./dailySpend";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "./localData";
import type { CycleKey } from "./period";

let n = 0;
const tx = (o: Partial<StoredTransaction>): StoredTransaction =>
  ({ id: `c${n++}`, amount: 10, currency: "USD", bucket: "NEEDS", description: "", date: "2026-11-01", paymentMethod: "cash", createdAt: "2026-11-01T10:00:00.000Z", ...o }) as StoredTransaction;
const NOV = "2026-11" as CycleKey;
const OCT = "2026-10" as CycleKey;
const NOW = new Date("2026-11-10T12:00:00");
const data = (rows: StoredTransaction[], extra: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 3000, transactions: rows, plannedCategories: ["education"], ...extra }) as LocalFinancials;

const ROWS = [
  tx({ category: "groceries", amount: 14, date: "2026-10-28" }),
  tx({ category: "groceries", amount: 20, date: "2026-11-01", description: "Supermarket" }),
  tx({ category: "dining", bucket: "WANTS", amount: 10, date: "2026-11-01" }),
  tx({ category: "education", amount: 500, date: "2026-11-02", description: "University fees" }),
  tx({ category: "transport", amount: 895_000, currency: "LBP", date: "2026-11-03" }), // $10 at its day's rate
  tx({ bucket: "SAVINGS", amount: 100, date: "2026-11-04" }),
  tx({ category: "dining", bucket: "TRANSFER", amount: 4, fx: { code: "EUR", amount: 3.7, kind: "back" }, date: "2026-11-06" } as Partial<StoredTransaction>), // change back: -4
  tx({ category: "dining", bucket: "WANTS", amount: 12, date: "2026-11-06" }),
  tx({ category: "shopping", bucket: "WANTS", amount: 9, currency: "EUR", date: "2026-11-08" }), // no EUR rate: left out
  tx({ category: "groceries", amount: 30, date: "2026-11-12" }), // dated ahead
];
const r = dailySpend(data(ROWS), NOV, NOW);
const day = (iso: string) => r.days.find((d) => d.iso === iso)!;

describe("each day's entries, for the day you tap", () => {
  it("lists every spending entry of the day, its name or else its category, in dollars", () => {
    expect(day("2026-11-01").entries).toEqual([
      { label: "Supermarket", category: "Groceries", amount: 20, planned: false },
      { label: "Dining out", category: "Dining out", amount: 10, planned: false },
    ]);
  });
  it("marks a planned payment, nets a change-back, and leaves out what isn't spending or has no rate", () => {
    expect(day("2026-11-02").entries).toEqual([{ label: "University fees", category: "Education", amount: 500, planned: true }]);
    expect(day("2026-11-03").entries.map((e) => e.amount)).toEqual([10]);
    expect(day("2026-11-04").entries).toEqual([]);
    expect(day("2026-11-06").entries.map((e) => e.amount)).toEqual([-4, 12]);
    expect(day("2026-11-08").entries).toEqual([]);
  });
  it("the entries add up to the day's total", () => {
    for (const d of r.days) expect(Math.round(d.entries.reduce((s, e) => s + e.amount, 0) * 100)).toBe(Math.round(d.total * 100));
  });
});

describe("the calendar", () => {
  const c = calendarOf(r, NOW);
  it("starts on Monday: 1 Nov 2026 is a Sunday, so six empty squares come first", () => {
    expect(c.blanks).toBe(6);
    expect(c.cells).toHaveLength(30);
    expect(c.cells[0]).toMatchObject({ iso: "2026-11-01", day: 1 });
    expect(c.cells[29]).toMatchObject({ iso: "2026-11-30", day: 30 });
  });
  it("each square holds the day's total; a day still to come holds none", () => {
    expect(c.cells[0].amount).toBe(30);
    expect(c.cells[1].amount).toBe(500);
    expect(c.cells[3].amount).toBe(0);
    expect(c.cells[11]).toMatchObject({ iso: "2026-11-12", amount: null, future: true });
  });
  it("marks today and the days with a planned payment", () => {
    expect(c.cells.filter((x) => x.today).map((x) => x.iso)).toEqual(["2026-11-10"]);
    expect(c.cells.filter((x) => x.planned).map((x) => x.iso)).toEqual(["2026-11-02"]);
  });
  it("shades a day by the daily budget ($2,400 over 30 days = $80): none, up to it, more than it", () => {
    expect(c.cells.map((x) => x.level).slice(0, 4)).toEqual([1, 2, 1, 0]);
    expect(c.cells[11].level).toBe(0);
  });
  it("with no salary there is no daily budget: any spending is the lighter shade", () => {
    const z = calendarOf(dailySpend(data(ROWS, { income: 0 }), NOV, NOW), NOW);
    expect(z.cells.map((x) => x.level).slice(0, 4)).toEqual([1, 1, 1, 0]);
  });
  it("follows the period's real dates: payday on the 25th runs 25 Oct to 24 Nov", () => {
    const p = dailySpend(data(ROWS, { cycleStartDay: 25 }), NOV, NOW);
    const k = calendarOf(p, NOW);
    expect(k.cells[0].iso).toBe(p.days[0].iso);
    expect(k.cells.at(-1)!.iso).toBe(p.days.at(-1)!.iso);
    expect(k.blanks).toBe((new Date(`${p.days[0].iso}T00:00:00`).getDay() + 6) % 7);
  });
});

describe("left to spend per day", () => {
  it("is the budget left over the days left, today included: ($2,400 - $578) / 21", () => {
    expect(leftPerDay(r, NOW)).toBe(86.76);
  });
  it("goes below zero once spending passes the budget", () => {
    const big = dailySpend(data([...ROWS, tx({ category: "groceries", amount: 3000, date: "2026-11-09" })], {}), NOV, NOW);
    expect(leftPerDay(big, NOW)).toBeLessThan(0);
  });
  it("has none with no salary, and none for a past period", () => {
    expect(leftPerDay(dailySpend(data(ROWS, { income: 0 }), NOV, NOW), NOW)).toBeNull();
    expect(leftPerDay(dailySpend(data(ROWS), OCT, NOW), NOW)).toBeNull();
  });
});

describe("a day's total in its square, short enough for a phone", () => {
  it("whole dollars under $1,000", () => {
    expect(shortMoney(0)).toBe("$0");
    expect(shortMoney(30)).toBe("$30");
    expect(shortMoney(499.6)).toBe("$500");
    expect(shortMoney(-4)).toBe("-$4");
  });
  it("thousands with one decimal, then whole thousands from $10,000", () => {
    expect(shortMoney(999.6)).toBe("$1k");
    expect(shortMoney(1000)).toBe("$1k");
    expect(shortMoney(1250)).toBe("$1.3k");
    expect(shortMoney(2040)).toBe("$2k");
    expect(shortMoney(12_400)).toBe("$12k");
    expect(shortMoney(-1500)).toBe("-$1.5k");
  });
});
