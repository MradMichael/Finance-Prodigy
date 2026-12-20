// Net worth breakdown (owner, 2026-12-12): tapping Assets or Liabilities on the Net worth card lists the items behind it.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import FinancialDashboard from "./FinancialDashboard";
import { ThemeProvider } from "../contexts/ThemeContext";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, migrateFinancials, type LocalFinancials } from "../lib/localData";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() }) }));
vi.mock("../lib/auth", () => ({ getSession: () => ({ userId: "u1", email: "u1@example.test", name: "U One" }), getRecoveryTokenForSync: vi.fn(async () => null) }));

beforeEach(() => { localStorage.clear(); vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ exists: true }), { status: 200 }))); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const AT = "2026-12-01T09:00:00.000Z";
const d = migrateFinancials({
  ...JSON.parse(JSON.stringify(DEFAULT_DATA)),
  income: 1500, lbpRate: 89500, lbpRateLog: [{ from: "2026-01-01", value: 89500 }],
  assets: [
    { id: "a1", name: "Car", value: 1000, currency: "USD", createdAt: AT, updatedAt: AT },
    { id: "a2", name: "Gold", value: 89_500_000, currency: "LBP", createdAt: AT, updatedAt: AT },
  ],
  debts: [{ id: "d1", name: "Loan", openingBalance: 5000, balance: 5000, apr: 10, minPayment: 200, currency: "USD", createdAt: AT, updatedAt: AT }],
}) as LocalFinancials;
const show = () => render(<ThemeProvider><FinancialDashboard data={computeDashboard(d)} financials={d} /></ThemeProvider>);

it("the card looks as before until a figure is tapped", () => {
  show();
  expect(screen.getByRole("button", { name: /Assets/ }).getAttribute("aria-expanded")).toBe("false");
  expect(screen.getByRole("button", { name: /Liabilities/ }).getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("list", { name: /assets/i })).toBeNull();
});

it("tapping Assets lists each asset, the lira one with its rate, and the total", () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: /Assets/ }));
  expect(screen.getByRole("button", { name: /Assets/ }).getAttribute("aria-expanded")).toBe("true");
  const list = screen.getByRole("list", { name: /assets/i });
  expect(within(list).getByText("Car")).toBeTruthy();
  expect(within(list).getByText("Gold")).toBeTruthy();
  expect(within(list).getByText(/L£89,500,000 at 89,500 per \$1/)).toBeTruthy();
  expect(within(list).getAllByText("$1,000")).toHaveLength(2);
});

it("tapping Liabilities shows the debts instead, and tapping again closes it", () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: /Assets/ }));
  fireEvent.click(screen.getByRole("button", { name: /Liabilities/ }));
  expect(screen.queryByRole("list", { name: /assets/i })).toBeNull();
  const list = screen.getByRole("list", { name: /liabilities/i });
  expect(within(list).getByText("Loan")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Liabilities/ }));
  expect(screen.queryByRole("list", { name: /liabilities/i })).toBeNull();
});

it("each item is its own row, with a faint line above every row but the first, so each amount reads beside its name", () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: /Assets/ }));
  const rows = within(screen.getByRole("list", { name: /assets/i })).getAllByRole("listitem");
  expect(rows).toHaveLength(2);
  expect(within(rows[0]).getByText("Car")).toBeTruthy();
  expect(within(rows[0]).getByText("$1,000")).toBeTruthy();
  expect(within(rows[1]).getByText("Gold")).toBeTruthy();
  expect(within(rows[1]).getByText("$1,000")).toBeTruthy();
  expect(rows[0].style.borderTopStyle).toBe("");
  expect(rows[1].style.borderTopStyle).toBe("solid");
  expect(rows[1].style.borderTopWidth).toBe("1px");
});
