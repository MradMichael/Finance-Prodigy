// Home's Budget card judges Needs and Wants against this period's budget plus what past periods left over, or less what
// they overspent. A warning says so under its sentence (docs/plans/four-from-the-list.md, 2).
//
// Perturbations (each turns a test here red): reading another bucket's carried amount; swapping "left over" and
// "overspent"; showing the line with nothing carried.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import FinancialDashboard from "./FinancialDashboard";
import { computeDashboard } from "../lib/computeDashboard";
import { spendingBudgetNote } from "../lib/savingsTargetNote";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "../lib/localData";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() }) }));

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-07-05T12:00:00")); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const tx = (id: string, bucket: StoredTransaction["bucket"], amount: number, date: string): StoredTransaction => ({ id, amount, currency: "USD", bucket, description: id, date, paymentMethod: "cash" });
/** $1,000 on 50/30/20: Needs $500, Wants $300 a month. */
const show = (...transactions: StoredTransaction[]) => {
  const d = { ...DEFAULT_DATA, userName: "Quartz Nine", income: 1000, budgetRule: "50-30-20", cycleStartDay: 1, transactions } as LocalFinancials;
  render(<FinancialDashboard data={computeDashboard(d)} financials={d} />);
};
const note = (bucket: "needs" | "wants") => screen.queryByTestId(`${bucket}-target-note`)?.textContent ?? null;

it("overspent in June: July's budget is smaller, and the warning says by how much", () => {
  show(tx("june", "WANTS", 400, "2026-06-10"), tx("july", "WANTS", 220, "2026-07-02"));
  expect(screen.getByText(/^Wants budget is already used up/)).toBeTruthy(); // 220 of 200
  expect(note("wants")).toBe("That budget is $200: $300 for this month, less $100 overspent in past months.");
});

it("left over from June: July's budget is larger, and the warning says by how much", () => {
  show(tx("june", "NEEDS", 350, "2026-06-10"), tx("july", "NEEDS", 660, "2026-07-02"));
  expect(screen.getByText(/^Needs budget is already used up/)).toBeTruthy(); // 660 of 650
  expect(note("needs")).toBe("That budget is $650: $500 for this month, plus $150 left over from past months.");
});

it("each warning carries its own bucket's line", () => {
  show(tx("n", "NEEDS", 600, "2026-06-10"), tx("w", "WANTS", 250, "2026-06-11"), tx("n2", "NEEDS", 450, "2026-07-02"), tx("w2", "WANTS", 400, "2026-07-03"));
  expect(note("needs")).toBe("That budget is $400: $500 for this month, less $100 overspent in past months.");
  expect(note("wants")).toBe("That budget is $350: $300 for this month, plus $50 left over from past months.");
});

it("nothing carried over: the warning alone", () => {
  show(tx("july", "WANTS", 400, "2026-07-02"));
  expect(screen.getByText(/^Wants budget is already used up/)).toBeTruthy();
  expect(note("wants")).toBeNull();
});

it("whole dollars, and the parts add up to the total shown", () => {
  expect(spendingBudgetNote(900.4, -300.4, "cycle")).toBe("That budget is $600: $900 for this cycle, less $300 overspent in past cycles.");
  expect(spendingBudgetNote(900, 0.4, "cycle")).toBeNull();
});
