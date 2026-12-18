// Phase 9-N, phase 6: split payment takes any two of your currencies, and the close and Balance Check boxes take a
// third currency's amounts in its own units. Red first against the phase 5 branch.
// Perturbations (each turns a test here red): the split's second leg stays lira whatever is picked; a leg's toggle
// offers the other leg's currency; the split toggle keeps saying "USD and LBP" once a third currency exists; a rial
// split leg isn't asked about; the close or Balance Check box caps rials at 100,000,000 units.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import InputPanel from "./InputPanel";
import CloseCycleModal from "./CloseCycleModal";
import BalanceCheckScreen from "./screens/BalanceCheckScreen";
import { ThemeProvider } from "../contexts/ThemeContext";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, migrateFinancials, addCurrency, type Currency, type LocalFinancials, type TrackedBalance } from "../lib/localData";
/** 2.4.143 Fix A: the close button names the cycle that just ended ("Close 27 Oct – 26 Nov"). */
const CLOSE_BUTTON = /^Close (?!cycle$|the cycle )/;

const NOW = new Date(2026, 11, 12, 10);
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const base = (o: Partial<LocalFinancials> = {}) => migrateFinancials({ ...JSON.parse(JSON.stringify(DEFAULT_DATA)), income: 3000, lbpRate: 89_500, cards: [], transactions: [], ...o }) as LocalFinancials;
const withEur = () => addCurrency(base(), "EUR", 0.92, NOW);
const withIrr = (o: Partial<LocalFinancials> = {}) => addCurrency(base(o), "IRR", 42_000, NOW);
const IRR_CASH: TrackedBalance = { id: "rial", name: "Rial cash", paymentMethod: "cash", currency: "IRR" as Currency, startingBalance: 1_000_000, startingDate: "2026-11-01" };

let latest: LocalFinancials;
function Panel({ initial }: { initial: LocalFinancials }) {
  const [d, setD] = useState(initial);
  latest = d;
  return <ThemeProvider><InputPanel financials={d} dashData={computeDashboard(d)} onChange={setD} onEdit={vi.fn()} onPay={vi.fn()} /></ThemeProvider>;
}
const type = (id: string, value: string) => fireEvent.change(document.getElementById(id)!, { target: { value } });
const add = () => fireEvent.click(screen.getByRole("button", { name: /\+ Add entry/ }));
/** The currency buttons under one split box (its label's column). */
const legToggle = (id: string, text: string) => within(document.querySelector(`label[for="${id}"]`)!.parentElement!).queryAllByRole("button").find((b) => b.getAttribute("aria-pressed") !== null && b.textContent?.includes(text));
const lineOf = (box: HTMLElement) => (box.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean)
  .map((id) => document.getElementById(id)?.textContent ?? "").find((t) => /^(The most this box takes is|Cut to) /.test(t)) ?? "";

describe("split payment, any two of your currencies", () => {
  it("with euros added: says two currencies, and a euro second leg saves dollars and euros, linked, no lira rate", () => {
    render(<Panel initial={withEur()} />);
    fireEvent.click(screen.getByRole("button", { name: "Split across two currencies?" }));
    fireEvent.click(legToggle("tx-split-lbp", "EUR")!);
    expect(screen.getByText("Amount (EUR)")).toBeTruthy();
    type("tx-split-usd", "10"); type("tx-split-lbp", "20");
    add();
    const rows = latest.transactions;
    expect(rows.map((t) => [t.amount, t.currency]).sort()).toEqual([[10, "USD"], [20, "EUR"]]);
    expect(rows[0].linkedPaymentId).toBe(rows[1].linkedPaymentId);
    expect(rows.every((t) => t.lbpRateAtEntry === undefined)).toBe(true);
  });
  it("a leg never offers the other leg's currency", () => {
    render(<Panel initial={withEur()} />);
    fireEvent.click(screen.getByRole("button", { name: "Split across two currencies?" }));
    expect(legToggle("tx-split-usd", "LBP")).toBeUndefined();
    expect(legToggle("tx-split-lbp", "USD")).toBeUndefined();
    expect(legToggle("tx-split-usd", "EUR")).toBeTruthy();
  });
  it("a rial leg under its threshold asks first", () => {
    render(<Panel initial={withIrr()} />);
    fireEvent.click(screen.getByRole("button", { name: "Split across two currencies?" }));
    fireEvent.click(legToggle("tx-split-lbp", "IRR")!);
    type("tx-split-usd", "10"); type("tx-split-lbp", "100");
    add();
    expect(screen.getByRole("dialog", { name: "Confirm low IRR amount" })).toBeTruthy();
    expect(latest.transactions).toHaveLength(0);
  });
});

describe("what doesn't change", () => {
  it("a dollar and lira account: the same toggle words, no currency buttons, dollars and lira saved", () => {
    render(<Panel initial={base()} />);
    fireEvent.click(screen.getByRole("button", { name: "Split across USD and LBP?" }));
    expect(legToggle("tx-split-lbp", "LBP")).toBeUndefined();
    type("tx-split-usd", "10"); type("tx-split-lbp", "895000");
    add();
    expect(latest.transactions.map((t) => [t.amount, t.currency]).sort()).toEqual([[10, "USD"], [895_000, "LBP"]]);
    expect(latest.transactions.find((t) => t.currency === "LBP")?.lbpRateAtEntry).toBe(89_500);
  });
});

describe("rial amounts in the close and Balance Check boxes", () => {
  it("the close box takes 200,000,000 rials (about $4,760) without a limit line", () => {
    const d = withIrr();
    render(<ThemeProvider><CloseCycleModal cycleLabel="November 2026" rows={[{ tb: IRR_CASH, expectedAtClose: 23.8 }]} adjustmentRows={[]} daysLate={0} rangeEnd="30/11/2026" lbpRateAtClose={89_500} rates={d.rates} toUSDAtClose={(a) => a / 42_000} reopenable onConfirm={vi.fn()} onCancel={vi.fn()} /></ThemeProvider>);
    const box = document.getElementById("close-amt-rial") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "200000000" } });
    expect(lineOf(box)).toBe("");
  });
  it("Balance Check's Update stays on for 200,000,000 rials", () => {
    const d = withIrr({ trackedBalances: [IRR_CASH] });
    render(<ThemeProvider><BalanceCheckScreen financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} /></ThemeProvider>);
    fireEvent.change(screen.getByPlaceholderText("What you have now"), { target: { value: "200000000" } });
    expect((screen.getByRole("button", { name: "Update" }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("closing a period with a euro account", () => {
  it("the record keeps the euro rate it counted the account at, beside the lira rate", () => {
    const EUR_CASH: TrackedBalance = { id: "eur", name: "Euro jar", paymentMethod: "cash", currency: "EUR" as Currency, startingBalance: 92, startingDate: "2026-11-01", startingAt: "2026-11-01T09:00:00.000Z" };
    const d = addCurrency(base({ cycleStartDay: 1, trackedBalances: [EUR_CASH] }), "EUR", 0.92, new Date(2026, 9, 1, 9));
    const onChange = vi.fn<(u: LocalFinancials) => void>();
    render(<ThemeProvider><BalanceCheckScreen financials={d} dashData={computeDashboard(d)} onChange={onChange} /></ThemeProvider>);
    fireEvent.click(screen.getByRole("button", { name: CLOSE_BUTTON }));
    fireEvent.change(screen.getByLabelText(/what Euro jar actually holds/i), { target: { value: "92" } });
    fireEvent.click(screen.getByRole("button", { name: /^close cycle$/i }));
    const closes = onChange.mock.calls[onChange.mock.calls.length - 1][0].periodCloses ?? [];
    expect(closes.at(-1)?.accounts[0]).toMatchObject({ currency: "EUR", actual: 92, rateAtClose: 0.92, lbpRateAtClose: 89_500 });
  });
});
