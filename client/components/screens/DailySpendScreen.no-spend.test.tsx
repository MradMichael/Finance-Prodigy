// No-spend days (docs/plans/no-spend-days.md): the line on Day by day. Every sentence checked.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import DailySpendScreen from "./DailySpendScreen";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "../../lib/localData";

let n = 0;
const tx = (o: Partial<StoredTransaction>): StoredTransaction =>
  ({ id: `s${n++}`, amount: 10, currency: "USD", bucket: "NEEDS", description: "x", date: "2026-11-01", paymentMethod: "cash", createdAt: "2026-11-01T10:00:00.000Z", ...o }) as StoredTransaction;

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-10T12:00:00")); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const ROWS = [
  tx({ amount: 14, date: "2026-10-28" }),
  tx({ amount: 30, date: "2026-11-01" }),
  tx({ amount: 500, date: "2026-11-02", category: "education" }),
  tx({ amount: 10, date: "2026-11-03" }),
];
const show = () => render(<ThemeProvider><DailySpendScreen financials={{ ...DEFAULT_DATA, income: 3000, transactions: ROWS, plannedCategories: ["education"] } as LocalFinancials} onChange={vi.fn()} /></ThemeProvider>);

it("this period: the count so far and the run up to yesterday", () => {
  show();
  expect(screen.getByText("No-spend days: 6 of 9 so far. 6 in a row, up to yesterday.")).toBeTruthy();
});

it("an earlier period: the count and the longest run", () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: /^Earlier/ }));
  expect(screen.getByText("No-spend days: 3 of 4. Longest run: 3 days.")).toBeTruthy();
});
