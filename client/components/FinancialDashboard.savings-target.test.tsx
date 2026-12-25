// Home's Budget card judges savings against this period's target plus what past periods carried over, and says so under
// the percentage (docs/plans/laptop-test-small-fixes.md, 2).
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import FinancialDashboard from "./FinancialDashboard";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "../lib/localData";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() }) }));

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-07-05T12:00:00")); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const tx = (id: string, bucket: StoredTransaction["bucket"], amount: number, date: string): StoredTransaction => ({ id, amount, currency: "USD", bucket, description: id, date, paymentMethod: "cash" });
/** $1,000 on 50/30/20: a savings target of $200 a month. */
const show = (...transactions: StoredTransaction[]) => {
  const d = { ...DEFAULT_DATA, userName: "Quartz Nine", income: 1000, budgetRule: "50-30-20", cycleStartDay: 1, transactions } as LocalFinancials;
  render(<FinancialDashboard data={computeDashboard(d)} financials={d} />);
};
const note = () => screen.queryByTestId("savings-target-note")?.textContent ?? null;

it("nothing saved in June: July's percentage is of $400, and the card says why", () => {
  show(tx("june", "NEEDS", 500, "2026-06-10"), tx("july", "SAVINGS", 40, "2026-07-02"));
  expect(screen.getByText(/^10% of this month's savings target met so far\./)).toBeTruthy(); // 40 of 400
  expect(note()).toBe("That target is $400: $200 for this month, plus $200 carried over from past months.");
});

it("saved ahead in June: the target is smaller, and the card says by how much", () => {
  show(tx("june", "SAVINGS", 300, "2026-06-10"), tx("july", "SAVINGS", 40, "2026-07-02"));
  expect(screen.getByText(/^40% of this month's savings target met so far\./)).toBeTruthy(); // 40 of 100
  expect(note()).toBe("That target is $100: $200 for this month, less $100 saved ahead in past months.");
});

it("nothing carried over: no line", () => {
  show(tx("july", "SAVINGS", 40, "2026-07-02"));
  expect(screen.getByText(/^20% of this month's savings target met so far\./)).toBeTruthy();
  expect(note()).toBeNull();
});

it("the target already met: a Wants warning on its own doesn't carry the line", () => {
  show(tx("june", "NEEDS", 500, "2026-06-10"), tx("july", "SAVINGS", 400, "2026-07-02"), tx("dinner", "WANTS", 900, "2026-07-03"));
  expect(screen.getByText(/^Wants budget is already used up/)).toBeTruthy();
  expect(note()).toBeNull();
});
