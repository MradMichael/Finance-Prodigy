// Log an entry, on Savings: the target and what it's made of (docs/plans/savings-target-words.md).
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import InputPanel from "../InputPanel";
import { computeDashboard } from "../../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "../../lib/localData";

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 6, 15, 12, 0), toFake: ["Date"] }); }); // 15 July 2026
afterEach(() => { cleanup(); vi.useRealTimers(); });

const tx = (id: string, bucket: StoredTransaction["bucket"], amount: number, date: string) =>
  ({ id, amount, currency: "USD", bucket, description: id, date, paymentMethod: "cash" }) as StoredTransaction;
/** $2,000 on 50/30/20, from the 1st: a savings target of $400 a month. */
function open(...transactions: StoredTransaction[]) {
  const d = { ...DEFAULT_DATA, income: 2000, budgetRule: "50-30-20", cycleStartDay: 1, lbpRate: 89_500, transactions } as LocalFinancials;
  render(<InputPanel financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} onEdit={vi.fn()} onPay={vi.fn()} />);
  const savings = screen.getAllByRole("button").find((b) => b.getAttribute("aria-pressed") !== null && b.textContent?.includes("Savings"))!;
  fireEvent.click(savings);
}
const target = () => screen.getByTestId("entry-savings-target").textContent;

it("the salary alone", () => {
  open();
  expect(target()).toBe("Savings target this month$40020% of this month's $2,000 income.");
});

it("a $300 gift: 20% of $2,300, not of the salary", () => {
  open(tx("gift", "INCOME", 300, "2026-07-10"));
  expect(target()).toBe("Savings target this month$46020% of this month's $2,300 income.");
});

it("a shortfall carried over from June is named", () => {
  open(tx("june", "SAVINGS", 300, "2026-06-10"));
  expect(target()).toBe("Savings target this month$50020% of this month's $2,000 income is $400, plus $100 carried over from past months.");
});
