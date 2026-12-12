// Phase 9-N, phase 4a (owner: "Start phase 4"): the screens for savings in a third currency. The Currency screen adds
// a currency with its rate typed either way round, lists each added one with its rate both ways and its staleness, and
// shows it in "Cash & assets, by currency"; the savings forms offer it. Written with the code (the library rules are
// pinned red-first in lib/savings-currencies-9n4a.test.ts).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import CurrencyScreen from "./screens/CurrencyScreen";
import { CurrencyToggle } from "./form/Primitives";
import { DEFAULT_DATA, migrateFinancials, addCurrency, type Currency, type LocalFinancials, type StoredAsset } from "../lib/localData";

const NOW = new Date(2026, 11, 12, 10); // 12 Dec 2026
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const base = (over: Partial<LocalFinancials> = {}) =>
  migrateFinancials({ ...JSON.parse(JSON.stringify(DEFAULT_DATA)), income: 3000, lbpRate: 89_500, ...over });
const asset = (id: string, value: number, currency: string): StoredAsset =>
  ({ id, name: id, value, currency: currency as Currency, createdAt: "2026-12-01T08:00:00.000Z" });

function renderWith(d: LocalFinancials) {
  const onChange = vi.fn();
  render(<CurrencyScreen financials={d} onChange={onChange} />);
  return onChange;
}

describe("9-N phase 4a: the Currency screen", () => {
  it("an account with only USD and LBP sees the add button and no currency rows", () => {
    renderWith(base());
    expect(screen.getByRole("button", { name: "+ Add a currency" })).toBeTruthy();
    expect(screen.queryByTestId(/currency-row-/)).toBeNull();
  });
  it("adds EUR from a rate typed as dollars per euro, showing it both ways first", () => {
    const onChange = renderWith(base());
    fireEvent.click(screen.getByRole("button", { name: "+ Add a currency" }));
    fireEvent.change(screen.getByLabelText("Currency code"), { target: { value: "eur" } });
    expect(screen.getByText("Euro")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "$ per 1 EUR" }));
    fireEvent.change(screen.getByLabelText("Today's rate"), { target: { value: "1.087" } });
    expect(screen.getByText("1 USD = 0.92 EUR · 1 EUR = 1.087 USD")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add EUR" }));
    const saved = onChange.mock.calls.at(-1)?.[0] as LocalFinancials;
    expect(saved.rates?.EUR?.live).toBeCloseTo(1 / 1.087, 12);
    expect(saved.currencies?.find((c) => c.code === "EUR")?.role).toBe("ledger");
  });
  it("says why a code can't be added, and the button does nothing", () => {
    const onChange = renderWith(addCurrency(base(), "EUR", 0.92, NOW));
    fireEvent.click(screen.getByRole("button", { name: "+ Add a currency" }));
    fireEvent.change(screen.getByLabelText("Currency code"), { target: { value: "XQZ" } });
    expect(screen.getByRole("alert").textContent).toMatch(/isn't a currency code/);
    fireEvent.change(screen.getByLabelText("Currency code"), { target: { value: "EUR" } });
    expect(screen.getByRole("alert").textContent).toBe("EUR is already one of your currencies.");
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(onChange).not.toHaveBeenCalled();
  });
  it("lists an added currency with its rate both ways, and a stale one offers the one-tap confirm", () => {
    const d = addCurrency(base(), "EUR", 0.92, new Date(2026, 11, 1, 9)); // 11 days ago
    const onChange = renderWith(d);
    const row = screen.getByTestId("currency-row-EUR");
    expect(row.textContent).toContain("1 USD = 0.92 EUR · 1 EUR = 1.087 USD");
    expect(row.textContent).toContain("Rate last updated 11 days ago.");
    fireEvent.click(screen.getByRole("button", { name: /Still 0.92 EUR per \$1/ }));
    const saved = onChange.mock.calls.at(-1)?.[0] as LocalFinancials;
    expect(saved.rates?.EUR).toEqual({ ...d.rates?.EUR, updatedAt: NOW.toISOString() });
  });
  it("changes a rate, logged from today", () => {
    const onChange = renderWith(addCurrency(base(), "EUR", 0.92, new Date(2026, 11, 1, 9)));
    fireEvent.click(screen.getByRole("button", { name: "Change the EUR rate" }));
    fireEvent.change(screen.getByLabelText("Which way round").parentElement!.querySelector("input")!, { target: { value: "0.95" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    const saved = onChange.mock.calls.at(-1)?.[0] as LocalFinancials;
    expect(saved.rates?.EUR?.live).toBe(0.95);
    expect(saved.rates?.EUR?.log.at(-1)).toMatchObject({ from: "2026-12-12", value: 0.95 });
  });
  it("'Cash & assets, by currency' shows a euro savings account in euros and in dollars", () => {
    renderWith(addCurrency(base({ assets: [asset("car", 1000, "USD"), asset("savings", 4600, "EUR")] }), "EUR", 0.92, NOW));
    expect(screen.getByText("€4,600.00")).toBeTruthy();
    expect(screen.getByText("≈ $5,000")).toBeTruthy();
    expect(screen.getByText("$6,000")).toBeTruthy(); // the donut's total: $1,000 + $5,000
  });
});

describe("9-N phase 4a: the savings forms offer added currencies", () => {
  it("offers each code given, labelled with its symbol; USD and LBP read as always", () => {
    const onChange = vi.fn();
    render(<CurrencyToggle value="USD" onChange={onChange} codes={["USD", "LBP", "EUR"]} />);
    expect(screen.getByRole("button", { name: "$ USD" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "L£ LBP" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "€ EUR" }));
    expect(onChange).toHaveBeenCalledWith("EUR");
  });
  it("with no codes given, exactly the two it always offered", () => {
    render(<CurrencyToggle value="USD" onChange={vi.fn()} />);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["$ USD", "L£ LBP"]);
  });
});
