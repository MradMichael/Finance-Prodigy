// The net worth forecast (docs/plans/four-from-the-audit.md, 2). Audit 2.5: it multiplied this cycle's result so far, so
// on day 2, just after a $2,000 salary, the year ahead read $24,000 higher, and it left savings out.
import { it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import StatisticsScreen from "./StatisticsScreen";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { computeDashboard } from "../../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "../../lib/localData";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 10, 2, 12)); }); // day 2 of November
afterEach(() => { cleanup(); vi.useRealTimers(); });

let n = 0;
const tx = (bucket: string, amount: number, date: string) => ({ id: `t${n++}`, amount, currency: "USD", bucket, description: "x", date, paymentMethod: "cash" }) as StoredTransaction;
function card(rows: StoredTransaction[]) {
  const d = { ...DEFAULT_DATA, income: 2000, assets: [{ id: "a1", name: "Car", value: 10_000, currency: "USD" }], transactions: rows } as unknown as LocalFinancials;
  render(<ThemeProvider><StatisticsScreen financials={d} dashData={computeDashboard(d)} /></ThemeProvider>);
  return screen.getByText("Net worth forecast").closest("div")!.textContent!;
}

it("goes by the usual month, savings included, not by the two days since payday", () => {
  // Each finished month: $1,500 of Needs and $200 saved, so $500 kept.
  const text = card(["08", "09", "10"].flatMap((m) => [tx("NEEDS", 1500, `2026-${m}-05`), tx("SAVINGS", 200, `2026-${m}-06`)]));
  expect(text).toContain("carried forward at your usual month: +$500, what you didn't spend on average in your last 3 finished months, savings included.");
  expect(text).toContain("3 months$11,500");
  expect(text).toContain("6 months$13,000");
  expect(text).toContain("12 months$16,000");
});

it("one finished month says so", () => {
  expect(card([tx("NEEDS", 1500, "2026-10-05")])).toContain("+$500, what you didn't spend in your last finished month, savings included.");
});

it("no finished month: it says when there will be a forecast, and shows none", () => {
  const text = card([tx("NEEDS", 100, "2026-11-01")]);
  expect(text).toContain("Your forecast shows once you've finished a month with income and spending logged.");
  expect(text).not.toContain("12 months");
});
