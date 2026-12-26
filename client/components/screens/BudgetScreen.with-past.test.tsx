// Budget's bars count this cycle alone, and Home's warnings count what past cycles left over or overspent, so Budget
// could say "headroom left" under a bucket Home called used up. A second line now says what's left with past cycles
// counted (docs/plans/four-from-the-list.md, 5).
//
// Perturbations (each turns a test here red): reading another bucket's carried amount; swapping "left" and "overspent";
// showing the line with nothing carried; changing the bar's own target or its line.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import BudgetScreen from "./BudgetScreen";
import { computeDashboard } from "../../lib/computeDashboard";
import { withPastPeriods } from "../../lib/savingsTargetNote";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "../../lib/localData";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 6, 15, 12)); });
afterEach(() => { vi.useRealTimers(); });

const tx = (id: string, bucket: StoredTransaction["bucket"], amount: number, date: string): StoredTransaction => ({ id, amount, currency: "USD", bucket, description: id, date, paymentMethod: "cash" });
/** $1,000 on 50/30/20: Needs $500, Wants $300, Savings $200 a month. */
function show(...transactions: StoredTransaction[]) {
  const d = { ...DEFAULT_DATA, income: 1000, budgetRule: "50-30-20", cycleStartDay: 1, transactions } as LocalFinancials;
  const dash = computeDashboard(d);
  render(<BudgetScreen financials={d} dashData={dash} onChange={vi.fn()} />);
  return (bucket: "NEEDS" | "WANTS") => dash.budgetPace.find((p) => p.bucket === bucket)!.status;
}
const line = (bucket: "needs" | "wants" | "savings") => screen.queryByTestId(`${bucket}-with-past`)?.textContent ?? null;

it("overspent in June: the bar has room, and the line says it's over, as Home does", () => {
  const home = show(tx("june", "WANTS", 400, "2026-06-10"), tx("july", "WANTS", 220, "2026-07-02"));
  expect(home("WANTS")).toBe("over");
  expect(screen.getByText(/target 30% · \$300/)).toBeInTheDocument();
  expect(screen.getByText(/^\$80(\.00)? of headroom left$/)).toBeInTheDocument();
  expect(line("wants")).toBe("Past months overspent $100, so the budget with them is $200: $20 over.");
});

it("left over from June: the bar is over, and the line says there's room, as Home does", () => {
  const home = show(tx("june", "NEEDS", 350, "2026-06-10"), tx("july", "NEEDS", 520, "2026-07-02"));
  expect(home("NEEDS")).not.toBe("over");
  expect(screen.getByText(/^\$20(\.00)? over\. Consider trimming needs/)).toBeInTheDocument();
  expect(line("needs")).toBe("Past months left $150, so the budget with them is $650: $130 left.");
});

it("savings: what June fell short adds to July's target", () => {
  show(tx("june", "SAVINGS", 50, "2026-06-10"), tx("july", "SAVINGS", 200, "2026-07-02"));
  expect(screen.getByText("Savings target met for this month.")).toBeInTheDocument();
  expect(line("savings")).toBe("Past months fell $150 short, so the target with them is $350: $150 to go.");
});

it("nothing carried over: no line", () => {
  show(tx("july", "WANTS", 220, "2026-07-02"));
  expect([line("needs"), line("wants"), line("savings")]).toEqual([null, null, null]);
});

it("the words for each case, in whole dollars", () => {
  expect(withPastPeriods("WANTS", 300, -400, 50, "cycle")).toBe("Past cycles overspent $400, so the budget with them is $0: $50 over.");
  expect(withPastPeriods("NEEDS", 500, 100, 600, "cycle")).toBe("Past cycles left $100, so the budget with them is $600: all used.");
  expect(withPastPeriods("SAVINGS", 200, -50, 150, "cycle")).toBe("Past cycles saved $50 ahead, so the target with them is $150: met.");
  expect(withPastPeriods("NEEDS", 500, 0.4, 100, "cycle")).toBeNull();
});
