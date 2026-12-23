// Your prices over time (docs/plans/prices-over-time.md): the section on Statistics. Every sentence checked.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import StatisticsScreen from "./StatisticsScreen";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "../../lib/localData";
import { computeDashboard } from "../../lib/computeDashboard";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-23T10:00:00")); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

let n = 0;
const tx = (m: number, category: string, amount: number): StoredTransaction =>
  ({ id: `t${n++}`, amount, currency: "USD", bucket: "NEEDS", category, description: category, date: `2026-${String(m).padStart(2, "0")}-10`, paymentMethod: "cash", createdAt: "2026-01-01T09:00:00.000Z" }) as StoredTransaction;
const show = (transactions: StoredTransaction[]) => {
  const d = { ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, transactions } as LocalFinancials;
  return render(<ThemeProvider><StatisticsScreen financials={d} dashData={computeDashboard(d)} /></ThemeProvider>);
};
const section = () => screen.getByRole("region", { name: "Your prices over time" });

it("a line for each usual category: up, down and about the same", () => {
  show([1, 2, 3, 4, 5, 6].flatMap((m) => [
    tx(m, "groceries", m <= 3 ? 100 : 130),
    tx(m, "transport", m <= 3 ? 80 : 72),
    tx(m, "utilities", 20),
  ]));
  const s = section().textContent!;
  expect(s).toContain("What your usual categories cost a month: your first three months against your latest three, out of the last 6.");
  expect(s).toContain("Groceries: from $100 to $130 a month, up 30%.");
  expect(s).toContain("Transport: from $80 to $72 a month, down 10%.");
  expect(s).toContain("Utilities: from $20 to $20 a month, about the same.");
});

it("before four finished periods with entries", () => {
  show([1, 2, 3].map((m) => tx(m, "groceries", 100)));
  expect(section().textContent).toContain("Shows once you have four finished months with entries.");
});
