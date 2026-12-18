// The savings encouragement on Home measured everyone against 20% ("the ideal 20%") whatever savings share their
// budget rule gives, and cheered any saving even when spending and saving together went past the income. It now uses
// the owner's own savings target, and says nothing about saving in a period that spent and saved more than came in.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeDashboard } from "./computeDashboard";
import { DEFAULT_DATA, type BudgetRuleKey, type LocalFinancials, type StoredTransaction } from "./localData";

const tx = (id: string, bucket: string, amount: number) =>
  ({ id, amount, currency: "USD", bucket, category: "other", description: id, date: "2026-07-05", createdAt: "2026-07-05T09:00:00.000Z", paymentMethod: "cash", type: "EXPENSE" }) as StoredTransaction;
const data = (income: number, rule: BudgetRuleKey, needs: number, wants: number, saved: number) =>
  ({ ...DEFAULT_DATA, userName: "T", income, budgetRule: rule, transactions: [tx("n", "NEEDS", needs), tx("w", "WANTS", wants), tx("s", "SAVINGS", saved)] }) as LocalFinancials;
const savingLines = (d: LocalFinancials) => computeDashboard(d).encouragements.filter((l) => /sav/i.test(l) && !/safety net/i.test(l));

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 6, 15)); });
afterEach(() => { vi.useRealTimers(); });

it("the owner's 14 Dec period: spending and saving past income, so no saving cheer", () => {
  expect(savingLines(data(1962, "70-20-10", 1255, 714, 200))).toEqual([
    "Spending and saving went past your income this month. What's left after spending is what can be saved.",
  ]);
});

it("at or above the owner's own 10% target", () => {
  expect(savingLines(data(1000, "70-20-10", 600, 200, 120))).toEqual([
    "12.0% saved this month: at or above your 10% target. Every extra dollar is compounding quietly in the background.",
  ]);
});

it("short of a 20% target: points from that target, not an ideal", () => {
  expect(savingLines(data(1000, "50-30-20", 400, 100, 150))).toEqual([
    "Saving 15.0% this month. You're 5.0 points from your 20% target, closer than you think.",
  ]);
});

it("short of a 10% target by more than half: the small-but-real line", () => {
  expect(savingLines(data(1000, "70-20-10", 600, 200, 40))).toEqual([
    "4.0% saved this month. Small, but it's real. The habit matters more than the amount right now.",
  ]);
});
