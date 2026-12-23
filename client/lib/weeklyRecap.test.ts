import { describe, it, expect } from "vitest";
import { weeklyRecap } from "./weeklyRecap";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "./localData";

let n = 0;
const tx = (date: string, amount: number, extra: Partial<StoredTransaction> = {}): StoredTransaction =>
  ({ id: `t${n++}`, amount, currency: "USD", bucket: "WANTS", category: "food", description: "x", date, paymentMethod: "cash", createdAt: `${date}T09:00:00.000Z`, ...extra }) as StoredTransaction;
const data = (transactions: StoredTransaction[], extra: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, transactions, ...extra }) as LocalFinancials;
const WED = new Date("2026-12-23T10:00:00"); // this week starts Mon 21 Dec; last week is 14-20 Dec

describe("weeklyRecap", () => {
  it("last week is the full Monday-to-Sunday week before this one", () => {
    const r = weeklyRecap(data([tx("2026-12-14", 10), tx("2026-12-20", 5), tx("2026-12-21", 99), tx("2026-12-13", 7)]), WED)!;
    expect(r).toMatchObject({ weekKey: "2026-12-21", from: "2026-12-14", to: "2026-12-20", spent: 15 });
  });
  it("the usual week averages the earlier full weeks (up to 8), from the first entry on", () => {
    const r = weeklyRecap(data([tx("2026-11-30", 40), tx("2026-12-07", 60), tx("2026-12-15", 30)]), WED)!;
    expect(r.usual).toBe(50);
    expect(r.weeksCompared).toBe(2);
    expect(r.diff).toBe(-20);
  });
  it("counts weeks with nothing spent in the usual week", () => {
    const r = weeklyRecap(data([tx("2026-11-23", 90), tx("2026-12-15", 30)]), WED)!;
    expect(r.weeksCompared).toBe(3);
    expect(r.usual).toBe(30);
  });
  it("stops at 8 earlier weeks", () => {
    const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const old = Array.from({ length: 12 }, (_, i) => tx(iso(new Date(2026, 8, 7 + i * 7)), 10));
    const r = weeklyRecap(data([...old, tx("2026-12-15", 10)]), WED)!;
    expect(r.weeksCompared).toBe(8);
  });
  it("needs two earlier weeks for a usual week", () => {
    const r = weeklyRecap(data([tx("2026-12-07", 60), tx("2026-12-15", 30)]), WED)!;
    expect(r.usual).toBeNull();
    expect(r.diff).toBeNull();
  });
  it("is null before there is a full week", () => {
    expect(weeklyRecap(data([]), WED)).toBeNull();
    expect(weeklyRecap(data([tx("2026-12-16", 30)]), WED)).toBeNull();
  });
  it("uses Day by day's rule: savings, income, transfers, debt payments and deleted rows don't count", () => {
    const r = weeklyRecap(data([
      tx("2026-12-14", 10, { bucket: "NEEDS" }),
      tx("2026-12-14", 500, { bucket: "SAVINGS" }),
      tx("2026-12-14", 3000, { bucket: "INCOME" } as Partial<StoredTransaction>),
      tx("2026-12-14", 200, { bucket: "NEEDS", debtId: "d1" } as Partial<StoredTransaction>),
      tx("2026-12-14", 70, { deletedAt: "2026-12-15T00:00:00.000Z" } as Partial<StoredTransaction>),
    ]), WED)!;
    expect(r.spent).toBe(10);
  });
  it("prices lira at the row's own day rate", () => {
    const r = weeklyRecap(data([tx("2026-12-14", 895_000, { currency: "LBP" })]), WED)!;
    expect(r.spent).toBe(10);
  });
  it("keeps planned categories apart", () => {
    const r = weeklyRecap(data([tx("2026-12-14", 20), tx("2026-12-15", 1200, { category: "education" })], { plannedCategories: ["education"] } as Partial<LocalFinancials>), WED)!;
    expect(r).toMatchObject({ spent: 20, planned: 1200 });
  });
});
