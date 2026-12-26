// docs/plans/audit-five-more.md, 2: Money you lent and Can I afford it? take any of the person's currencies.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import LentScreen from "./LentScreen";
import AffordScreen from "./AffordScreen";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { computeDashboard } from "../../lib/computeDashboard";
import { DEFAULT_DATA, migrateFinancials, addCurrency, type LocalFinancials } from "../../lib/localData";

const NOW = new Date(2026, 11, 21, 10);
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const base = () => migrateFinancials({ ...JSON.parse(JSON.stringify(DEFAULT_DATA)), income: 3000, lbpRate: 89_500 });
const withEur = () => addCurrency(base(), "EUR", 0.8, NOW); // €80 is $100
const toggle = (text: string) => screen.queryAllByRole("button").find((b) => b.getAttribute("aria-pressed") !== null && b.textContent?.trim() === text);
const type = (label: string, v: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } });

let latest: LocalFinancials;
function Lent({ initial }: { initial: LocalFinancials }) {
  const [d, setD] = useState(initial);
  latest = d;
  return <LentScreen financials={d} onChange={setD} />;
}

describe("Money you lent", () => {
  it("a euro loan is kept in euros, and the total counts it in dollars", () => {
    render(<ThemeProvider><Lent initial={withEur()} /></ThemeProvider>);
    type("Who", "Maya");
    fireEvent.click(toggle("€ EUR")!);
    type("Amount", "80");
    fireEvent.click(screen.getByRole("button", { name: "+ Add" }));
    expect(latest.moneyLent![0]).toMatchObject({ person: "Maya", amount: 80, currency: "EUR" });
    expect(latest.moneyLent![0].lbpRateAtEntry).toBeUndefined();
    expect(screen.getByText("$100")).toBeTruthy();
    expect(screen.getByText("By 1 person, other currencies at today's rates.")).toBeTruthy();

    const row = within(screen.getByRole("listitem", { name: "Maya" }));
    fireEvent.click(row.getByRole("button", { name: "Paid back" }));
    type("Amount paid back (EUR)", "30");
    fireEvent.click(row.getByRole("button", { name: "Save repayment" }));
    expect(latest.moneyLent![0].repayments[0].amount).toBe(30);
    expect(row.getByText("Paid back €30.00 so far")).toBeTruthy();
  });

  it("with no currency added, it offers dollars and lira, as before", () => {
    render(<ThemeProvider><Lent initial={base()} /></ThemeProvider>);
    expect(toggle("L£ LBP")).toBeTruthy();
    expect(toggle("€ EUR")).toBeUndefined();
  });
});

describe("Can I afford it?", () => {
  it("a euro price is checked in dollars at today's rate", () => {
    const d = withEur();
    render(<ThemeProvider><AffordScreen financials={d} dashData={computeDashboard(d)} /></ThemeProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Every month" }));
    fireEvent.click(toggle("€ EUR")!);
    type("Price", "80");
    expect(screen.getByRole("region", { name: "Answer" }).textContent).toContain("A year of it$1,200");
    expect(screen.getByText("Nothing here is saved. Other currencies use today's rates.")).toBeTruthy();
  });

  it("with no currency added, it offers dollars and lira, as before", () => {
    const d = base();
    render(<ThemeProvider><AffordScreen financials={d} dashData={computeDashboard(d)} /></ThemeProvider>);
    expect(toggle("€ EUR")).toBeUndefined();
    expect(screen.getByText("Nothing here is saved. Lira prices use your current lira rate.")).toBeTruthy();
  });
});
