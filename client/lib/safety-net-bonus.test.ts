// The safety net's target (docs/plans/four-from-the-audit.md, 3). Audit 2.7: a one-time bonus doubled it for that cycle,
// so 100% covered read 50%.
import { it, expect, beforeEach, afterEach, vi } from "vitest";
import { computeDashboard } from "./computeDashboard";
import { affordInputsFor } from "./affordability";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "./localData";

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 10, 20, 12), toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });

const entry = (bucket: string, amount: number) => ({ id: `t-${bucket}-${amount}`, amount, currency: "USD", bucket, description: "x", date: "2026-11-10", paymentMethod: "cash" }) as StoredTransaction;
const BONUS = entry("INCOME", 2000);
const data = (o: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, income: 2000, emergencyFundTargetMonths: 6, emergencyFundBalance: 6000, emergencyFundOpeningBalance: 6000, transactions: [], ...o }) as LocalFinancials;

it("a bonus leaves the target, the share funded and the months covered as they were", () => {
  const before = computeDashboard(data()).emergencyFund;
  expect(before).toMatchObject({ targetAmount: 6000, pctFunded: 100, coverageMonths: 6 }); // 6 months of 50% of $2,000
  const after = computeDashboard(data({ transactions: [BONUS] }));
  expect(after.emergencyFund).toEqual(before);
  expect(after.month.income).toBe(4000); // the cycle's own income still counts it
  expect(after.budgetTargets.needs).toBe(2000);
});

it("Can I afford it? reads the same months of essentials", () => {
  const d = data({ transactions: [BONUS] });
  expect(affordInputsFor(d, computeDashboard(d), 100, "once").safetyNet).toEqual({ balance: 6000, targetAmount: 6000, targetMonths: 6 });
});

it("a raise saved in Setup still moves the target", () => {
  expect(computeDashboard(data({ income: 3000 })).emergencyFund.targetAmount).toBe(9000);
});

it("no income in Setup: what was logged this cycle, then what Needs cost, as before", () => {
  expect(computeDashboard(data({ income: 0, transactions: [BONUS] })).emergencyFund.targetAmount).toBe(6000);
  expect(computeDashboard(data({ income: 0, transactions: [entry("NEEDS", 400)] })).emergencyFund.targetAmount).toBe(2400);
});
