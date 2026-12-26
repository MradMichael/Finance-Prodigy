// docs/plans/audit-five-more.md, 4: with cards saved and none picked, a form asks which card and waits, so nothing is saved
// as "paid by card" with no card on it.
import { describe, it, expect, vi, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import InputPanel from "./InputPanel";
import PayDebtSheet from "./PayDebtSheet";
import EditTransactionSheet from "./EditTransactionSheet";
import GoalsScreen from "./screens/GoalsScreen";
import { ExchangeForm } from "./ForeignCashForms";
import { ThemeProvider } from "../contexts/ThemeContext";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredCard, type StoredDebt, type StoredGoal, type StoredTransaction } from "../lib/localData";

afterEach(cleanup);

const VISA: StoredCard = { id: "c1", type: "Visa", last4: "4242", label: "Visa •••• 4242" };
const AMEX: StoredCard = { id: "c2", type: "Amex", last4: "1111", label: "Amex •••• 1111" };
const start = (o: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, income: 3000, cards: [VISA, AMEX], transactions: [], ...o }) as LocalFinancials;
const ASK = "Choose a card, or add one.";

let latest: LocalFinancials;
function Panel({ initial }: { initial: LocalFinancials }) {
  const [d, setD] = useState(initial);
  latest = d;
  return <InputPanel financials={d} dashData={computeDashboard(d)} onChange={setD} onEdit={vi.fn()} onPay={vi.fn()} />;
}
const method = (name: string) => fireEvent.click(screen.getAllByRole("button").find((b) => b.textContent?.trim().endsWith(name) && !b.textContent.includes("New"))!);
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;

describe("Log an entry", () => {
  const amount = () => fireEvent.change(document.getElementById("tx-amount")!, { target: { value: "46.80" } });

  it("asks which card, and waits for one", () => {
    render(<Panel initial={start()} />);
    amount();
    expect(screen.queryByText(ASK)).toBeNull(); // cash
    method("Card");
    expect(screen.getByText(ASK)).toBeTruthy();
    expect(button(/\+ Add entry/).disabled).toBe(true);
    fireEvent.click(button(AMEX.label));
    expect(screen.queryByText(ASK)).toBeNull();
    fireEvent.click(button(/\+ Add entry/));
    expect(latest.transactions[0]).toMatchObject({ paymentMethod: "card", cardId: "c2" });
  });

  it("a new card typed in full counts as picked", () => {
    render(<Panel initial={start()} />);
    amount(); method("Card");
    fireEvent.click(button("+ New card"));
    expect(button(/\+ Add entry/).disabled).toBe(true);
    fireEvent.change(document.getElementById("new-card-last4")!, { target: { value: "9876" } });
    fireEvent.click(button(/\+ Add entry/));
    expect(latest.cards).toHaveLength(3);
    expect(latest.transactions[0].cardId).toBe(latest.cards[2].id);
  });

  it("with no card saved there's nothing to choose from, so it saves as before", () => {
    render(<Panel initial={start({ cards: [] })} />);
    amount(); method("Card");
    expect(screen.queryByText(ASK)).toBeNull();
    fireEvent.click(button(/\+ Add entry/));
    expect(latest.transactions[0]).toMatchObject({ paymentMethod: "card" });
  });
});

it("Pay a debt asks and waits", () => {
  const debt = { id: "d1", name: "Car loan", openingBalance: 500, balance: 500, apr: 0, minPayment: 50, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z" } as StoredDebt;
  const onChange = vi.fn();
  render(<ThemeProvider><PayDebtSheet debt={debt} financials={start({ debts: [debt] })} onChange={onChange} onClose={vi.fn()} /></ThemeProvider>);
  fireEvent.change(document.getElementById("pay-debt-amount")!, { target: { value: "50" } });
  method("Card");
  expect(screen.getByText(ASK)).toBeTruthy();
  expect(button("Save").disabled).toBe(true);
  fireEvent.click(button(VISA.label));
  fireEvent.click(button("Save"));
  expect((onChange.mock.calls.at(-1)![0] as LocalFinancials).transactions[0].cardId).toBe("c1");
});

it("a goal's payment asks and waits, Enter included", () => {
  const goal = { id: "g1", name: "Trip", emoji: "T", targetAmount: 1000, currentAmount: 0, currency: "USD", targetDate: "2030-01-01", createdAt: "2026-01-01T00:00:00.000Z" } as StoredGoal;
  const d = start({ goals: [goal] });
  const onChange = vi.fn();
  render(<ThemeProvider><GoalsScreen dashData={computeDashboard(d)} financials={d} onChange={onChange} onEdit={vi.fn()} /></ThemeProvider>);
  fireEvent.click(screen.getByRole("button", { name: /Add payment/ }));
  const box = screen.getByPlaceholderText(/Custom amount/);
  fireEvent.change(box, { target: { value: "50" } });
  method("Card");
  expect(button("Pay").disabled).toBe(true);
  fireEvent.keyDown(box, { key: "Enter" });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(button(VISA.label));
  fireEvent.click(button("Pay"));
  expect((onChange.mock.calls.at(-1)![0] as LocalFinancials).transactions[0].cardId).toBe("c1");
});

it("an exchange asks for the card it was paid with, and the one it went to", () => {
  render(<ThemeProvider><ExchangeForm financials={start()} onChange={vi.fn()} onDone={vi.fn()} /></ThemeProvider>);
  method("Card");
  expect(button("Save exchange").disabled).toBe(true);
  fireEvent.click(button(VISA.label));
  expect(button("Save exchange").disabled).toBe(false);
  fireEvent.change(document.getElementById("fx-ex-code")!, { target: { value: "LBP" } });
  const into = within(screen.getByText("Received into").parentElement!);
  fireEvent.click(into.getByRole("button", { name: /Card$/ }));
  expect(button("Save exchange").disabled).toBe(true);
  fireEvent.click(into.getByRole("button", { name: AMEX.label }));
  expect(button("Save exchange").disabled).toBe(false);
});

describe("Edit an entry", () => {
  const TX = { id: "t1", amount: 46.8, currency: "USD", bucket: "WANTS", description: "Bistro Margaux", date: "2026-10-03", paymentMethod: "cash" } as StoredTransaction;
  const open = (tx: StoredTransaction) => {
    const onChange = vi.fn();
    render(<ThemeProvider><EditTransactionSheet transaction={tx} financials={start({ transactions: [tx] })} onChange={onChange} onClose={vi.fn()} /></ThemeProvider>);
    return onChange;
  };

  it("changed to Card, it asks and waits", () => {
    const onChange = open(TX);
    method("Card");
    expect(screen.getByText(ASK)).toBeTruthy();
    expect(button("Save").disabled).toBe(true);
    fireEvent.click(button(AMEX.label));
    fireEvent.click(button("Save"));
    expect((onChange.mock.calls.at(-1)![0] as LocalFinancials).transactions[0]).toMatchObject({ paymentMethod: "card", cardId: "c2" });
  });

  it("saved earlier with no card: its description can still be edited", () => {
    const onChange = open({ ...TX, paymentMethod: "card" });
    fireEvent.change(document.getElementById("edit-tx-desc")!, { target: { value: "Bistro" } });
    fireEvent.click(button("Save"));
    expect((onChange.mock.calls.at(-1)![0] as LocalFinancials).transactions[0]).toMatchObject({ description: "Bistro" });
  });
});
