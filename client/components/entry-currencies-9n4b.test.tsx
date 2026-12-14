// Phase 9-N, phase 4b (plan "ESSA beyond two currencies"; owner, 12 Dec, relayed as phase 4b): the forms for entries,
// recurring items and debts offer each of the person's currencies, and the screens that list rows show a third
// currency in its own units. Red first against the 4a branch (the toggles offered USD and LBP only).
// Perturbations (each turns a test here red): the entry toggle leaves out the added currency; the form forgets a
// euro entry's currency on this device; the mistyped check isn't asked for a currency of 1,000 or more per dollar, or
// the dialog names LBP for it; the recurring list shows a euro bill with "$"; the debt balance label says "$" for
// euros; the history screen shows no dollar line under a euro row; "Spend by currency" leaves euros out.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import InputPanel from "./InputPanel";
import EditTransactionSheet from "./EditTransactionSheet";
import TransactionsScreen from "./screens/TransactionsScreen";
import CurrencyScreen from "./screens/CurrencyScreen";
import LbpMistypeDialog from "./LbpMistypeDialog";
import { ThemeProvider } from "../contexts/ThemeContext";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, migrateFinancials, addCurrency, todayISO, type Currency, type LocalFinancials, type StoredTransaction, type StoredRecurring } from "../lib/localData";
import type { Session } from "../lib/auth";

const NOW = new Date(2026, 11, 12, 10); // 12 Dec 2026
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); localStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); });

const EUR = "EUR" as Currency;
const session: Session = { userId: "u1", email: "quartz@example.invalid", name: "Quartz Nine" };
const base = (over: Partial<LocalFinancials> = {}) =>
  migrateFinancials({ ...JSON.parse(JSON.stringify(DEFAULT_DATA)), income: 3000, lbpRate: 89_500, cards: [], ...over });
const withEur = (d: LocalFinancials = base()) => addCurrency(d, "EUR", 0.92, NOW);
const row = (over: Partial<StoredTransaction> = {}) =>
  ({ id: "t1", amount: 46, currency: EUR, bucket: "WANTS", description: "Dinner", date: "2026-12-05", paymentMethod: "cash", createdAt: "2026-12-05T08:00:00.000Z", ...over }) as StoredTransaction;

let latest: LocalFinancials;
function Harness({ initial, withSession = false }: { initial: LocalFinancials; withSession?: boolean }) {
  const [d, setD] = useState(initial);
  latest = d;
  return <InputPanel financials={d} dashData={computeDashboard(d)} onChange={setD} onEdit={vi.fn()} onPay={vi.fn()} session={withSession ? session : undefined} />;
}
const toggle = (text: string) => screen.getAllByRole("button").find((b) => b.getAttribute("aria-pressed") !== null && b.textContent?.trim() === text);
const amount = (v: string) => fireEvent.change(document.getElementById("tx-amount")!, { target: { value: v } });
const add = () => fireEvent.click(screen.getByRole("button", { name: /\+ Add entry/ }));
const openManage = (section: RegExp) => {
  fireEvent.click(screen.getByRole("button", { name: /Manage/ }));
  fireEvent.click(screen.getByRole("button", { name: section }));
};

describe("Log an entry", () => {
  it("offers euros once they're one of your currencies, and logs a euro row without a lira rate", () => {
    render(<Harness initial={withEur()} />);
    fireEvent.click(toggle("€ EUR")!);
    amount("46");
    add();
    expect(latest.transactions[0]).toMatchObject({ amount: 46, currency: "EUR", date: todayISO() });
    expect(latest.transactions[0].lbpRateAtEntry).toBeUndefined();
  });
  it("an account with only dollars and lira sees the same two choices as before", () => {
    render(<Harness initial={base()} />);
    expect(toggle("$ USD")).toBeTruthy();
    expect(toggle("L£ LBP")).toBeTruthy();
    expect(toggle("€ EUR")).toBeUndefined();
  });
  it("opens on euros when the last entry on this device was in euros", () => {
    localStorage.setItem("essa_entry_last_u1", JSON.stringify({ currency: "EUR", paymentMethod: "cash" }));
    render(<Harness initial={withEur()} withSession />);
    expect(toggle("€ EUR")!.getAttribute("aria-pressed")).toBe("true");
  });
  it("asks about a low amount in a currency of 1,000 or more per dollar, naming that currency", () => {
    render(<Harness initial={addCurrency(base(), "IRR", 42_000, NOW)} />);
    fireEvent.click(toggle("IRR IRR")!);
    amount("200");
    add();
    expect(screen.getByRole("dialog", { name: "Confirm low IRR amount" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "No, save it as 200 IRR" }));
    expect(latest.transactions[0]).toMatchObject({ amount: 200, currency: "IRR" });
  });
  it("never asks about a small euro amount", () => {
    render(<Harness initial={withEur()} />);
    fireEvent.click(toggle("€ EUR")!);
    amount("2");
    add();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(latest.transactions[0]).toMatchObject({ amount: 2, currency: "EUR" });
  });
});

describe("the low-amount dialog", () => {
  it("reads as before for lira", () => {
    render(<LbpMistypeDialog amount={400} onFix={vi.fn()} onSave={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Confirm low LBP amount" }).textContent).toContain("400 LBP is unusually low for a real purchase");
    expect(screen.getByRole("button", { name: "No, save it as 400 LBP" })).toBeTruthy();
  });
});

describe("Recurring Payments", () => {
  const gym: StoredRecurring = { id: "r-gym", name: "Gym", emoji: "🔁", amount: 23, currency: EUR, frequency: "monthly", bucket: "NEEDS", startDate: "2026-12-01", endDate: null, totalAmount: null, createdAt: "2026-12-01T08:00:00.000Z" } as StoredRecurring;
  it("adds a euro bill", () => {
    render(<Harness initial={withEur()} />);
    openManage(/Recurring Payments/);
    fireEvent.change(document.getElementById("new-rec-name")!, { target: { value: "Gym" } });
    fireEvent.change(document.getElementById("new-rec-amount")!, { target: { value: "23" } });
    fireEvent.click(toggle("€ EUR")!);
    fireEvent.click(screen.getByRole("button", { name: "+ Add recurring" }));
    expect(latest.recurring.at(-1)).toMatchObject({ name: "Gym", amount: 23, currency: "EUR" });
  });
  it("lists a euro bill in euros, not with a dollar sign", () => {
    render(<Harness initial={withEur(base({ recurring: [gym] }))} />);
    openManage(/Recurring Payments/);
    expect(screen.getAllByText((_, el) => el?.tagName === "P" && /^€23\.00 · Monthly/.test(el.textContent ?? "")).length).toBeGreaterThan(0);
  });
});

describe("Debts", () => {
  it("a euro debt's balance label shows the euro sign", () => {
    render(<Harness initial={withEur()} />);
    openManage(/Debts/);
    fireEvent.click(toggle("€ EUR")!);
    expect(screen.getByLabelText("Balance (€)")).toBeTruthy();
  });
});

describe("rows already in euros", () => {
  it("the edit sheet offers euros", () => {
    const d = withEur(base({ transactions: [row()] }));
    render(<ThemeProvider><EditTransactionSheet transaction={d.transactions[0]} financials={d} onChange={vi.fn()} onClose={vi.fn()} /></ThemeProvider>);
    expect(toggle("€ EUR")!.getAttribute("aria-pressed")).toBe("true");
  });
  it("the history shows a euro row in euros with its dollars beneath, at its day's rate", () => {
    render(<TransactionsScreen financials={withEur(base({ transactions: [row()] }))} onChange={vi.fn()} onEdit={vi.fn()} />);
    expect(screen.getByText("€46.00")).toBeTruthy();
    expect(screen.getByText("$50.00")).toBeTruthy();
  });
  it("'This period's spending, by currency' shows euros", () => {
    render(<CurrencyScreen financials={withEur(base({ transactions: [row()] }))} onChange={vi.fn()} />);
    expect(screen.getByText("€46.00")).toBeTruthy();
    expect(screen.getByText("≈ $50")).toBeTruthy();
  });
});
