// A safety net or a goal whose balance went below 0 (more taken out than put in) showed a negative percent, like
// "Safety net is only -20% funded", and the negative figure pulled the health score down past what an empty fund
// scores. Both percents now stop at 0.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeDashboard } from "./computeDashboard";
import { goalPercent, DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "./localData";

const efRow = (id: string, efAmount: number) =>
  ({ id, amount: Math.abs(efAmount), currency: "USD", bucket: "SAVINGS", description: id, date: "2026-12-05", createdAt: "2026-12-05T12:00:00.000Z", paymentMethod: "cash", efAmount }) as StoredTransaction;
const data = (transactions: StoredTransaction[]) => ({
  ...DEFAULT_DATA, userName: "T", income: 1000, cycleStartDay: 1, emergencyFundTargetMonths: 3, emergencyFundOpeningBalance: 0, transactions,
}) as LocalFinancials;

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 15, 12)); });
afterEach(() => { vi.useRealTimers(); });

it("a safety net below 0 reads 0% funded, and scores as an empty one", () => {
  const below = computeDashboard(data([efRow("out", -300)]));
  const empty = computeDashboard(data([{ ...efRow("out", -300), efAmount: 0 }])); // the same entry, nothing taken from the fund
  expect(below.emergencyFund.pctFunded).toBe(0);
  expect(below.health.components.find((c) => c.key === "ef")!.score).toBe(0);
  expect(below.health.components.find((c) => c.key === "ef")!.detail).toBe("Safety net 0% funded");
  expect(below.health.score).toBe(empty.health.score);
  expect(below.alerts.find((a) => a.id === "ef-underfunded")!.message).toBe("Safety net is only 0% funded");
});

it("a safety net above 0 reads as before", () => {
  const d = computeDashboard(data([efRow("in", 300)]));
  expect(d.emergencyFund.pctFunded).toBe(Math.round((300 / d.emergencyFund.targetAmount) * 100));
});

it("a goal below 0 reads 0%, and one above 0 as before", () => {
  expect(goalPercent(-50, 1000, false)).toBe(0);
  expect(goalPercent(0, 1000, false)).toBe(0);
  expect(goalPercent(250, 1000, false)).toBe(25);
  expect(goalPercent(995, 1000, false)).toBe(99);
  expect(goalPercent(-50, 1000, true)).toBe(100);
});
