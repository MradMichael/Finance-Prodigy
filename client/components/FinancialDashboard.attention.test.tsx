// Needs attention on Home (docs/plans/laptop-test-fixes.md, 2): with several bills due, the old-rate warnings still show,
// and "Show 2 more" opens the rest.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import FinancialDashboard from "./FinancialDashboard";
import { ThemeProvider } from "../contexts/ThemeContext";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, addCurrency, type LocalFinancials } from "../lib/localData";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
const NOW = new Date(2026, 11, 25, 10);
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

type Alerts = ReturnType<typeof computeDashboard>["alerts"];
const bill = (n: number, severity: "critical" | "warning" = "warning"): Alerts[number] => ({ id: `renewal-r${n}`, severity, message: `Bill ${n} is due`, screen: "overview" });
const base = addCurrency({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, lbpRateUpdatedAt: daysAgo(24).toISOString() } as LocalFinancials, "EUR", 0.92, daysAgo(24));
/** Home with these lines ahead of the account's own two old-rate warnings, and these after them. */
function show(before: Alerts, after: Alerts = []) {
  const data = computeDashboard(base);
  const rates = data.alerts.filter((x) => x.id.startsWith("rate-stale"));
  expect(rates).toHaveLength(2);
  const onNavigate = vi.fn();
  render(<ThemeProvider><FinancialDashboard data={{ ...data, alerts: [...before, ...rates, ...after] }} financials={base} onNavigate={onNavigate} /></ThemeProvider>);
  return onNavigate;
}
const card = () => within(screen.getByRole("heading", { name: "Needs attention" }).parentElement!);

it("one overdue bill and two due: both old-rate warnings still show, and open Currency", () => {
  const onNavigate = show([bill(1, "critical"), bill(2), bill(3)]);
  expect(card().getByText("LBP rate hasn't been updated in 24 days")).toBeTruthy();
  fireEvent.click(card().getByText("EUR rate hasn't been updated in 24 days"));
  expect(onNavigate).toHaveBeenCalledWith("currency");
  expect(card().queryByRole("button", { name: /^Show/ })).toBeNull();
});

it("lines past the third are counted, and open and close with one button", () => {
  show([bill(1, "critical"), bill(2), bill(3), bill(4), bill(5)]);
  expect(card().queryByText("Bill 4 is due")).toBeNull();
  const more = card().getByRole("button", { name: "Show 2 more" });
  expect(more.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(more);
  expect(card().getByText("Bill 4 is due")).toBeTruthy();
  expect(card().getByText("Bill 5 is due")).toBeTruthy();
  fireEvent.click(card().getByRole("button", { name: "Show fewer" }));
  expect(card().queryByText("Bill 4 is due")).toBeNull();
});
