// The Overview's three cards (Income, Spent, Saved) didn't show what was left after spending and saving, and the
// Spent card rounded its share of income to a whole percent, so $1,969 spent on $1,962 in read "100% of income,
// before saving". Spending past income now says by how much, and a line under the cards gives what's left after
// spending and saving, or how far they went past the income.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import FinancialDashboard from "./FinancialDashboard";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "../lib/localData";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() }) }));

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-10-28T12:00:00")); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const tx = (id: string, bucket: StoredTransaction["bucket"], amount: number): StoredTransaction => ({ id, amount, currency: "USD", bucket, description: id, date: "2026-10-26", paymentMethod: "cash" });
const month = (income: number, needs: number, wants: number, savings: number) =>
  ({ ...DEFAULT_DATA, userName: "Quartz Nine", income, budgetRule: "70-20-10", transactions: [tx("n", "NEEDS", needs), tx("w", "WANTS", wants), ...(savings ? [tx("s", "SAVINGS", savings)] : [])] }) as LocalFinancials;
const show = (d: LocalFinancials) => render(<FinancialDashboard data={computeDashboard(d)} financials={d} />);
const card = (label: string) => screen.getByText(label).parentElement!.textContent!;
const left = () => screen.getByTestId("month-left").textContent!.replace(/\s+/g, " ");

it("the owner's 14 Dec period: spending $7 past income, and $207 past it with saving", () => {
  show(month(1962, 1255, 714, 200));
  expect(card("Spent")).toContain("$1,969");
  expect(card("Spent")).toContain("$7 more than your income");
  expect(card("Spent")).not.toContain("100% of income");
  expect(left()).toBe("Spending and saving went $207 past your income");
});

it("spending within income, saving past what was left", () => {
  show(month(3000, 2000, 800, 400));
  expect(card("Spent")).toContain("93% of income, before saving");
  expect(left()).toBe("Spending and saving went $200 past your income");
});

it("money left: says how much", () => {
  show(month(3000, 1000, 500, 200));
  expect(card("Spent")).toContain("50% of income, before saving");
  expect(left()).toBe("Left after spending and saving: $1,300");
});

it("exactly used up: nothing left, nothing past", () => {
  show(month(3000, 2000, 800, 200));
  expect(left()).toBe("Left after spending and saving: $0");
});
