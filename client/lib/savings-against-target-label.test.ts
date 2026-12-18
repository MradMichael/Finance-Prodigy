// The health score's savings line was labelled "Savings rate" while its figure is a score against the owner's own
// savings target (100/100 at 10.2% saved against a 10% target), not the rate. It is now "Savings against target".
// The period's real savings rate keeps its own label on Home and Budget.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeDashboard } from "./computeDashboard";
import { DEFAULT_DATA, type LocalFinancials } from "./localData";

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 6, 15)); });
afterEach(() => { vi.useRealTimers(); });

it("the savings part of the health score is named for what it measures", () => {
  const d = { ...DEFAULT_DATA, userName: "T", income: 1000, budgetRule: "70-20-10" } as LocalFinancials;
  const part = computeDashboard(d).health.components.find((c) => c.key === "savings")!;
  expect(part.label).toBe("Savings against target");
});
