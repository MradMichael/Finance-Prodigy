// Bill went up (docs/plans/bill-went-up.md): a line under a bill whose last payment cost more than the one before.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import RecurringScreen from "./RecurringScreen";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials, type StoredRecurring, type StoredTransaction } from "../../lib/localData";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-24T12:00:00")); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const bill = { id: "r1", name: "Internet", emoji: "🌐", amount: 52, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: "2026-09-05", endDate: null, totalAmount: null, createdAt: "2026-09-01T00:00:00.000Z" } as StoredRecurring;
const pay = (cycleDate: string, amount: number): StoredTransaction =>
  ({ id: `p${cycleDate}`, amount, currency: "USD", bucket: "NEEDS", description: "Internet", date: cycleDate, paymentMethod: "cash", recurringId: "r1", cycleDate, createdAt: `${cycleDate}T09:00:00.000Z` }) as StoredTransaction;
const data = (transactions: StoredTransaction[]) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, recurring: [bill], transactions }) as LocalFinancials;
const show = (d: LocalFinancials) => render(<ThemeProvider><RecurringScreen financials={d} onEdit={vi.fn()} /></ThemeProvider>);

it("says the bill went up, with both amounts", () => {
  show(data([pay("2026-09-05", 45), pay("2026-10-05", 45), pay("2026-11-05", 52)]));
  expect(screen.getByText("Went up: $52.00 last time, $45.00 the time before.")).toBeTruthy();
});

it("says nothing when the last payment was the same or less", () => {
  show(data([pay("2026-10-05", 52), pay("2026-11-05", 52)]));
  expect(screen.queryByText(/^Went up:/)).toBeNull();
  cleanup();
  show(data([pay("2026-10-05", 60), pay("2026-11-05", 52)]));
  expect(screen.queryByText(/^Went up:/)).toBeNull();
});
