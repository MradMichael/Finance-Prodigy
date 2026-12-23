// Weekly recap (docs/plans/weekly-recap.md): the Last week card on Home. Every sentence checked.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import WeeklyRecapCard, { WEEKLY_RECAP_KEY } from "./WeeklyRecap";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "../../lib/localData";

beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-23T10:00:00")); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

let n = 0;
const tx = (date: string, amount: number, extra: Partial<StoredTransaction> = {}): StoredTransaction =>
  ({ id: `t${n++}`, amount, currency: "USD", bucket: "WANTS", category: "food", description: "x", date, paymentMethod: "cash", createdAt: `${date}T09:00:00.000Z`, ...extra }) as StoredTransaction;
const data = (transactions: StoredTransaction[], extra: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, transactions, ...extra }) as LocalFinancials;
const show = (d: LocalFinancials) => render(<ThemeProvider><WeeklyRecapCard financials={d} /></ThemeProvider>);
const card = () => screen.getByRole("region", { name: "Last week" });

it("last week's spending against the usual week, less", () => {
  show(data([tx("2026-11-30", 40), tx("2026-12-07", 60), tx("2026-12-15", 30)]));
  expect(card().textContent).toContain("14/12/2026 to 20/12/2026");
  expect(card().textContent).toContain("You spent $30.00 day to day.");
  expect(card().textContent).toContain("That's $20.00 less than your usual week ($50.00).");
});

it("more, about the same, and no usual week yet", () => {
  show(data([tx("2026-11-30", 40), tx("2026-12-07", 60), tx("2026-12-15", 80)]));
  expect(card().textContent).toContain("That's $30.00 more than your usual week ($50.00).");
  cleanup();
  show(data([tx("2026-11-30", 40), tx("2026-12-07", 60), tx("2026-12-15", 51)]));
  expect(card().textContent).toContain("About the same as your usual week ($50.00).");
  cleanup();
  show(data([tx("2026-12-07", 60), tx("2026-12-15", 30)]));
  expect(card().textContent).toContain("Once you have a few full weeks, ESSA will compare them.");
});

it("names planned payments, kept apart", () => {
  show(data([tx("2026-11-30", 40), tx("2026-12-07", 60), tx("2026-12-15", 30), tx("2026-12-16", 1200, { category: "education" })], { plannedCategories: ["education"] } as Partial<LocalFinancials>));
  expect(card().textContent).toContain("Planned payments, kept apart: $1,200.00.");
});

it("Hide until next week hides it for this week only", () => {
  const d = data([tx("2026-11-30", 40), tx("2026-12-07", 60), tx("2026-12-15", 30)]);
  show(d);
  fireEvent.click(screen.getByRole("button", { name: "Hide until next week" }));
  expect(screen.queryByRole("region", { name: "Last week" })).toBeNull();
  expect(localStorage.getItem(WEEKLY_RECAP_KEY)).toBe("2026-12-21");
  cleanup();
  vi.setSystemTime(new Date("2026-12-28T10:00:00"));
  show(d);
  expect(card()).toBeTruthy();
});

it("no card before a full week", () => {
  show(data([tx("2026-12-16", 30)]));
  expect(screen.queryByRole("region", { name: "Last week" })).toBeNull();
});
