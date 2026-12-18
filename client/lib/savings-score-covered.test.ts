// The health score's savings part counts saving only up to what income left after spending (Needs and Wants). A
// period that spent past its income, or saved more than was left, doesn't score as fully saved: with $1,000 in,
// $900 spent and $200 put into savings, $100 of that saving came from beyond the income, so the score reads 10% of
// income saved against a 20% target, not 20%. The period's own savings rate (month.savingsRatePct) is unchanged.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeDashboard } from "./computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "./localData";

const tx = (id: string, bucket: string, amount: number) =>
  ({ id, amount, currency: "USD", bucket, category: "other", description: id, date: "2026-07-05", createdAt: "2026-07-05T09:00:00.000Z", paymentMethod: "cash", type: "EXPENSE" }) as StoredTransaction;
const data = (needs: number, wants: number, saved: number) =>
  ({ ...DEFAULT_DATA, userName: "T", income: 1000, budgetRule: "50-30-20", transactions: [tx("n", "NEEDS", needs), tx("w", "WANTS", wants), tx("s", "SAVINGS", saved)] }) as LocalFinancials;
const savingsPart = (d: LocalFinancials) => computeDashboard(d).health.components.find((c) => c.key === "savings")!;

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 6, 15)); });
afterEach(() => { vi.useRealTimers(); });

it("saving more than income left: only the covered part counts", () => {
  const d = data(600, 300, 200);
  const part = savingsPart(d);
  expect(part.score).toBe(50);
  expect(part.detail).toContain("10.0% of income saved");
  expect(part.detail).toContain("$100 of saving went past your income");
  expect(computeDashboard(d).month.savingsRatePct).toBe(20);
});

it("spending past income: none of the saving counts", () => {
  const part = savingsPart(data(700, 350, 100));
  expect(part.score).toBe(0);
  expect(part.detail).toContain("0.0% of income saved");
  expect(part.detail).toContain("$100 of saving went past your income");
});

it("saving within what was left: unchanged", () => {
  const part = savingsPart(data(500, 200, 150));
  expect(part.score).toBe(75);
  expect(part.detail).toBe("15.0% of income saved (target 20% of income)");
});
