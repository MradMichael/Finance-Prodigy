import { describe, it, expect } from "vitest";
import { pricesOverTime } from "./pricesOverTime";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "./localData";

let n = 0;
const tx = (date: string, category: string, amount: number, extra: Partial<StoredTransaction> = {}): StoredTransaction =>
  ({ id: `t${n++}`, amount, currency: "USD", bucket: "NEEDS", category, description: category, date, paymentMethod: "cash", createdAt: `${date}T09:00:00.000Z`, ...extra }) as StoredTransaction;
const data = (transactions: StoredTransaction[]) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, transactions }) as LocalFinancials;
const NOW = new Date("2026-12-23T10:00:00"); // finished months: Dec 2025 to Nov 2026
const month = (i: number) => `2026-${String(i).padStart(2, "0")}-10`; // 1 = January 2026

describe("pricesOverTime", () => {
  it("first three against latest three, for a usual category", () => {
    const rows = [1, 2, 3, 4, 5, 6].map((m) => tx(month(m), "groceries", m <= 3 ? 100 : 130));
    const p = pricesOverTime(data(rows), NOW);
    expect(p.ready).toBe(true);
    expect(p.periods).toBe(6);
    expect(p.rows).toEqual([expect.objectContaining({ key: "groceries", label: "Groceries", from: 100, to: 130, pct: 30, values: [100, 100, 100, 130, 130, 130] })]);
  });
  it("needs four counted periods", () => {
    const p = pricesOverTime(data([1, 2, 3].map((m) => tx(month(m), "groceries", 100))), NOW);
    expect(p.ready).toBe(false);
    expect(p.rows).toEqual([]);
  });
  it("a category in fewer than three quarters of the periods isn't usual", () => {
    const rows = [...[1, 2, 3, 4, 5, 6, 7, 8].map((m) => tx(month(m), "groceries", 100)), ...[1, 2, 3, 4, 5].map((m) => tx(month(m), "transport", 50))];
    expect(pricesOverTime(data(rows), NOW).rows.map((r) => r.key)).toEqual(["groceries"]);
    const six = [...[1, 2, 3, 4, 5, 6, 7, 8].map((m) => tx(month(m), "groceries", 100)), ...[1, 2, 3, 4, 5, 6].map((m) => tx(month(m), "transport", 50))];
    expect(pricesOverTime(data(six), NOW).rows.map((r) => r.key)).toEqual(["groceries", "transport"]);
  });
  it("a period with no entries doesn't count; the current period is left out; only the last 12", () => {
    const rows = [
      tx("2025-10-10", "groceries", 999), tx("2025-11-10", "groceries", 999), // more than 12 periods back
      tx(month(1), "groceries", 100), tx(month(2), "groceries", 100), tx(month(3), "groceries", 100),
      tx(month(8), "groceries", 200), tx(month(9), "groceries", 200), tx(month(10), "groceries", 200),
      tx("2026-12-05", "groceries", 999), // this period
    ];
    const p = pricesOverTime(data(rows), NOW);
    expect(p.periods).toBe(6);
    expect(p.rows[0]).toMatchObject({ from: 100, to: 200, pct: 100 });
  });
  it("savings, deleted rows and Uncategorized are left out", () => {
    const rows = [1, 2, 3, 4].flatMap((m) => [
      tx(month(m), "groceries", 100),
      tx(month(m), "investments", 500, { bucket: "SAVINGS" }),
      tx(month(m), "groceries", 70, { deletedAt: "2026-12-01T00:00:00.000Z" } as Partial<StoredTransaction>),
      tx(month(m), "", 40),
    ]);
    expect(pricesOverTime(data(rows), NOW).rows.map((r) => [r.key, r.to])).toEqual([["groceries", 100]]);
  });
  it("at most six, the largest latest first", () => {
    const cats = ["a", "b", "c", "d", "e", "f", "g"];
    const rows = [1, 2, 3, 4].flatMap((m) => cats.map((c, i) => tx(month(m), c, 10 * (i + 1))));
    expect(pricesOverTime(data(rows), NOW).rows.map((r) => r.key)).toEqual(["g", "f", "e", "d", "c", "b"]);
  });
  it("no change percent from nothing", () => {
    const rows = [1, 2, 3, 4, 5, 6].map((m) => tx(month(m), "groceries", m <= 3 ? 0.001 : 50));
    expect(pricesOverTime(data([...rows, ...[1, 2, 3, 4, 5, 6].map((m) => tx(month(m), "rent", 10))]), NOW).rows.find((r) => r.key === "groceries")?.pct ?? null).toBeNull();
  });
});
