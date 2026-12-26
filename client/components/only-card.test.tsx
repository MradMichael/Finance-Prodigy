// docs/plans/only-card.md: with one card saved, choosing Card picks it, on every form that asks how something was paid.
// Left unpicked, the entry was saved as "paid by card" with no card, which that card's balance and net worth don't count.
import { describe, it, expect, vi, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import InputPanel from "./InputPanel";
import PayDebtSheet from "./PayDebtSheet";
import EditTransactionSheet from "./EditTransactionSheet";
import { ThemeProvider } from "../contexts/ThemeContext";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredCard, type StoredDebt, type StoredTransaction, type TrackedBalance } from "../lib/localData";

afterEach(cleanup);

const VISA: StoredCard = { id: "c1", type: "Visa", last4: "4242", label: "Visa •••• 4242" };
const AMEX: StoredCard = { id: "c2", type: "Amex", last4: "1111", label: "Amex •••• 1111" };
const start = (o: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, income: 3000, cards: [VISA], transactions: [], ...o }) as LocalFinancials;

let latest: LocalFinancials;
function Harness({ initial }: { initial: LocalFinancials }) {
  const [d, setD] = useState(initial);
  latest = d;
  return <InputPanel financials={d} dashData={computeDashboard(d)} onChange={setD} onEdit={vi.fn()} onPay={vi.fn()} />;
}
const method = (name: string) => fireEvent.click(screen.getAllByRole("button").find((b) => b.textContent?.trim().endsWith(name) && !b.textContent.includes("New"))!);
const amount = (v: string) => fireEvent.change(document.getElementById("tx-amount")!, { target: { value: v } });
const add = () => fireEvent.click(screen.getByRole("button", { name: /\+ Add entry/ }));
const picked = (label: string) => screen.getByRole("button", { name: label }).getAttribute("aria-pressed") === "true";

describe("Log an entry", () => {
  it("one card: choosing Card picks it, and the entry is on it", () => {
    render(<Harness initial={start()} />);
    method("Card");
    expect(picked(VISA.label)).toBe(true);
    amount("46.80"); add();
    expect(latest.transactions[0]).toMatchObject({ paymentMethod: "card", cardId: "c1", cardLabel: VISA.label });
  });

  it("so the card's balance counts it", () => {
    const tb = { id: "tb1", name: VISA.label, paymentMethod: "card", cardId: "c1", currency: "USD", startingBalance: 500, startingDate: "2026-01-01" } as TrackedBalance;
    render(<Harness initial={start({ trackedBalances: [tb] })} />);
    const before = computeDashboard(latest).balanceChecks[0].expected!;
    method("Card"); amount("46.80"); add();
    expect(computeDashboard(latest).balanceChecks[0].expected).toBeCloseTo(before - 46.8, 2);
  });

  it("two cards: nothing is picked for the person", () => {
    render(<Harness initial={start({ cards: [VISA, AMEX] })} />);
    method("Card");
    expect(picked(VISA.label)).toBe(false);
    expect(picked(AMEX.label)).toBe(false);
  });

  it("Cancel on a new card goes back to the only one", () => {
    render(<Harness initial={start()} />);
    method("Card");
    fireEvent.click(screen.getByRole("button", { name: "+ New card" }));
    expect(picked(VISA.label)).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(picked(VISA.label)).toBe(true);
  });

  it("Cash keeps no card", () => {
    render(<Harness initial={start()} />);
    method("Card"); method("Cash"); amount("5"); add();
    expect(latest.transactions[0].cardId).toBeUndefined();
  });
});

describe("Pay a debt (the shared picker)", () => {
  const DEBT = { id: "d1", name: "Car loan", openingBalance: 500, balance: 500, apr: 0, minPayment: 50, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z" } as StoredDebt;
  it("one card: the payment is on it", () => {
    const onChange = vi.fn();
    render(<ThemeProvider><PayDebtSheet debt={DEBT} financials={start({ debts: [DEBT] })} onChange={onChange} onClose={vi.fn()} /></ThemeProvider>);
    method("Card");
    fireEvent.change(document.getElementById("pay-debt-amount")!, { target: { value: "50" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const saved = onChange.mock.calls.at(-1)![0] as LocalFinancials;
    expect(saved.transactions.find((t) => t.debtId === "d1")).toMatchObject({ debtId: "d1", paymentMethod: "card", cardId: "c1" });
  });
});

describe("Edit an entry", () => {
  const TX = { id: "t1", amount: 46.8, currency: "USD", bucket: "WANTS", description: "Bistro Margaux", date: "2026-10-03", paymentMethod: "card" } as StoredTransaction;
  const open = (tx: StoredTransaction) => {
    const onChange = vi.fn();
    render(<ThemeProvider><EditTransactionSheet transaction={tx} financials={start({ transactions: [tx] })} onChange={onChange} onClose={vi.fn()} /></ThemeProvider>);
    return onChange;
  };

  it("one card: choosing Card picks it", () => {
    const onChange = open({ ...TX, paymentMethod: "cash" });
    method("Card");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((onChange.mock.calls.at(-1)![0] as LocalFinancials).transactions[0]).toMatchObject({ paymentMethod: "card", cardId: "c1" });
  });

  it("an entry saved earlier with no card keeps it that way until Card is tapped", () => {
    const onChange = open(TX);
    fireEvent.change(document.getElementById("edit-tx-desc")!, { target: { value: "Bistro" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((onChange.mock.calls.at(-1)![0] as LocalFinancials).transactions[0].cardId).toBeUndefined();
  });
});
