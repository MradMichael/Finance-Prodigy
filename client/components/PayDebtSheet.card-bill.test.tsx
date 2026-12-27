// Paying off a card (docs/plans/four-from-the-audit.md, 1), from a debt's Pay sheet. Audit 2.2: a credit card's payment
// was set to Needs unless it was changed, so what was already logged on the card counted twice.
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import PayDebtSheet from "./PayDebtSheet";
import { ThemeProvider } from "../contexts/ThemeContext";
import { DEFAULT_DATA, derivedDebtBalance, type LocalFinancials, type StoredDebt } from "../lib/localData";

afterEach(cleanup);
const debt = (name: string) => ({ id: "d1", name, openingBalance: 500, balance: 500, apr: 0, minPayment: 50, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z" }) as StoredDebt;
function open(d: StoredDebt) {
  const onChange = vi.fn<(d: LocalFinancials) => void>();
  render(<ThemeProvider><PayDebtSheet debt={d} financials={{ ...DEFAULT_DATA, income: 2000, debts: [d], transactions: [] } as LocalFinancials} onChange={onChange} onClose={vi.fn()} /></ThemeProvider>);
  return onChange;
}
const type = (name: string) => screen.getByRole("button", { name: new RegExp(name) });
const amount = (v: string) => fireEvent.change(screen.getByLabelText("Amount", { exact: true }), { target: { value: v } });
const save = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;

it("a card starts with no type picked, and Save waits for one", () => {
  const onChange = open(debt("Credit card"));
  expect(["Needs", "Wants", "Savings", "Paying off a card"].map((n) => type(n).getAttribute("aria-pressed"))).toEqual(["false", "false", "false", "false"]);
  amount("200");
  expect(screen.getByText("Pick a type for this payment.")).toBeTruthy();
  expect(save().disabled).toBe(true);
  fireEvent.click(save());
  expect(onChange).not.toHaveBeenCalled();
});

it("Paying off a card lowers the debt and isn't spending", () => {
  const d = debt("Credit card");
  const onChange = open(d);
  amount("200");
  fireEvent.click(type("Paying off a card"));
  expect(screen.queryByLabelText("Category")).toBeNull();
  fireEvent.click(save());
  const written = onChange.mock.calls[0][0];
  expect(written.transactions).toHaveLength(1);
  expect(written.transactions[0]).toMatchObject({ bucket: "TRANSFER", amount: -200, debtId: "d1", paymentMethod: "cash" });
  expect(derivedDebtBalance(d, written.transactions, written)).toBe(300);
});

it("any other debt starts on Needs, as before", () => {
  open(debt("Car loan"));
  expect(type("Needs").getAttribute("aria-pressed")).toBe("true");
});
