// Phase 9-N, phase 5: the exchange form, once a currency is one of yours, records money changed into it as
// CUR-06 records lira: two linked transfers, asking where it went, not spending. Red first against the 4b branch.
// Perturbations (each turns a test here red): a euro exchange stays a Travel row after euros are added; the paid
// toggle offers the currency being received; dollars can't be received from euros; the moves line names lira.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { ExchangeForm } from "./ForeignCashForms";
import { ThemeProvider } from "../contexts/ThemeContext";
import { DEFAULT_DATA, migrateFinancials, addCurrency, type LocalFinancials } from "../lib/localData";

const NOW = new Date(2026, 11, 12, 10);
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const base = () => migrateFinancials({ ...JSON.parse(JSON.stringify(DEFAULT_DATA)), income: 3000, lbpRate: 89_500, cards: [] }) as LocalFinancials;
const withEur = () => addCurrency(base(), "EUR", 0.92, NOW);
const show = (d: LocalFinancials) => {
  const onChange = vi.fn<(u: LocalFinancials) => void>();
  render(<ThemeProvider><ExchangeForm financials={d} onChange={onChange} onDone={vi.fn()} /></ThemeProvider>);
  return onChange;
};
const type = (id: string, value: string) => fireEvent.change(document.getElementById(id)!, { target: { value } });
const toggle = (text: string) => screen.getAllByRole("button").find((b) => b.getAttribute("aria-pressed") !== null && b.textContent?.trim() === text);
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save exchange" }));

describe("changing money into a currency of yours", () => {
  it("euros, once added: asks where they went, no trip, says it moves the money, not spending", () => {
    show(withEur());
    type("fx-ex-code", "EUR"); type("fx-ex-paid", "100"); type("fx-ex-received", "92");
    expect(screen.getByText("Received into")).toBeTruthy();
    expect(screen.queryByText(/Counts as Travel spending/)).toBeNull();
    expect(screen.getByText("Moves $100.00 into EUR cash. Not counted as spending.")).toBeTruthy();
  });
  it("saves two linked transfers: dollars out, euros in", () => {
    const onChange = show(withEur());
    type("fx-ex-code", "EUR"); type("fx-ex-paid", "100"); type("fx-ex-received", "92");
    save();
    const rows = onChange.mock.calls[0][0].transactions;
    expect(rows.map((t) => [t.amount, t.currency, t.bucket])).toEqual([[-100, "USD", "TRANSFER"], [92, "EUR", "TRANSFER"]]);
    expect(rows[1].linkedPaymentId).toBe(rows[0].linkedPaymentId);
  });
  it("is paid in your other currencies, never the one received", () => {
    show(withEur());
    type("fx-ex-code", "EUR");
    expect(toggle("$ USD")).toBeTruthy();
    expect(toggle("L£ LBP")).toBeTruthy();
    expect(toggle("€ EUR")).toBeUndefined();
  });
  it("euros back into dollars", () => {
    const onChange = show(withEur());
    type("fx-ex-code", "USD");
    fireEvent.click(toggle("€ EUR")!);
    type("fx-ex-paid", "46"); type("fx-ex-received", "50");
    save();
    const rows = onChange.mock.calls[0][0].transactions;
    expect(rows.map((t) => [t.amount, t.currency])).toEqual([[-46, "EUR"], [50, "USD"]]);
  });
});

describe("what doesn't change", () => {
  it("lira: the same words, paid in dollars only", () => {
    show(withEur());
    type("fx-ex-code", "LBP"); type("fx-ex-paid", "100"); type("fx-ex-received", "8900000");
    expect(screen.getByText("Moves $100.00 into lira cash. Not counted as spending.")).toBeTruthy();
    expect(toggle("€ EUR")).toBeUndefined();
  });
  it("euros before they're one of yours: one Travel row, as before", () => {
    const onChange = show(base());
    type("fx-ex-code", "EUR"); type("fx-ex-paid", "100"); type("fx-ex-received", "92");
    expect(screen.getByText(/Counts as Travel spending of \$100\.00\./)).toBeTruthy();
    save();
    expect(onChange.mock.calls[0][0].transactions).toHaveLength(1);
  });
  it("another code with euros added stays a Travel row", () => {
    const onChange = show(withEur());
    type("fx-ex-code", "GBP"); type("fx-ex-paid", "100"); type("fx-ex-received", "79");
    save();
    expect(onChange.mock.calls[0][0].transactions[0]).toMatchObject({ bucket: "WANTS", fx: { code: "GBP", amount: 79, kind: "exchange" } });
  });
  it("USD is still refused on a two-currency account", () => {
    show(base());
    type("fx-ex-code", "USD"); type("fx-ex-paid", "100"); type("fx-ex-received", "100");
    save();
    expect(within(screen.getByRole("status")).getByText("Use a three-letter currency code other than USD, like EUR, or LBP for lira.")).toBeTruthy();
  });
});
