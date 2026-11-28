// Session 68's plan, step E (owner approved, session 69): the entry form's gentle question. On an Income entry (not
// split) whose description looks like money borrowed or paid back, one line under the type tiles asks, with three
// buttons. They only set the form; nothing is saved until "+ Add entry". "Record as paid back to me" makes it a
// Transfer (the category stays); "Record as a loan" makes it a Transfer and picks "Money borrowed for": the debt the
// description names if exactly one (not yet received), otherwise "A new debt". "Keep as income" hides the question
// until the form is cleared.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import InputPanel from "../InputPanel";
import { computeDashboard } from "../../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredDebt } from "../../lib/localData";

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 10, 13, 12, 0), toFake: ["Date"] }); }); // 13 November 2026
afterEach(() => { cleanup(); vi.useRealTimers(); });

const S19 = "This looks like money borrowed or paid back to you. Neither counts as income.";
let latest: LocalFinancials;
let writes = 0;
function Harness({ initial }: { initial: LocalFinancials }) {
  const [d, setD] = useState(initial);
  latest = d;
  return <InputPanel financials={d} dashData={computeDashboard(d)} onChange={(n) => { writes++; setD(n); }} onEdit={vi.fn()} onPay={vi.fn()} />;
}
const VISA: StoredDebt = { id: "d1", name: "Visa", balance: 900, openingBalance: 900, apr: 20, minPayment: 25, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z" };
const start = (o: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, cards: [], debts: [VISA], transactions: [], ...o }) as LocalFinancials;
const tileOn = (text: string) => screen.getAllByRole("button").find((b) => b.getAttribute("aria-pressed") !== null && b.textContent?.includes(text))!;
const toggle = (text: string) => fireEvent.click(tileOn(text));
const amount = (v: string) => fireEvent.change(document.getElementById("tx-amount")!, { target: { value: v } });
const desc = (v: string) => fireEvent.change(document.getElementById("tx-desc")!, { target: { value: v } });
const add = () => fireEvent.click(screen.getByRole("button", { name: /\+ Add entry/ }));
const question = () => screen.queryByText(S19);
const borrowedFor = () => screen.queryByLabelText("Money borrowed for", { exact: true }) as HTMLSelectElement | null;
function open(initial = start()) { render(<Harness initial={initial} />); writes = 0; }

it("asks on Income for a matching description, with its three buttons", () => {
  open();
  toggle("Income");
  desc("DAD for Fuel");
  expect(question()).toBeTruthy();
  for (const b of ["Record as a loan", "Record as paid back to me", "Keep as income"]) expect(screen.getByRole("button", { name: b })).toBeTruthy();
});

it("doesn't ask on another type, for a description that doesn't match, or on a split entry", () => {
  open();
  desc("DAD for Fuel");
  for (const t of ["Needs", "Wants", "Savings", "Transfer"]) { toggle(t); expect(question()).toBeNull(); }
  toggle("Income");
  desc("Salary bonus");
  expect(question()).toBeNull();
  desc("DAD for Fuel");
  fireEvent.click(screen.getByRole("button", { name: "Split across USD and LBP?" }));
  expect(question()).toBeNull();
});

it("Record as paid back to me: a Transfer, the category kept; saved only on + Add entry", () => {
  open();
  toggle("Income");
  amount("25");
  desc("DAD for Fuel");
  fireEvent.change(document.getElementById("tx-category")!, { target: { value: "transport" } });
  fireEvent.click(screen.getByRole("button", { name: "Record as paid back to me" }));
  expect(writes).toBe(0);
  expect(tileOn("Transfer").getAttribute("aria-pressed")).toBe("true");
  expect(question()).toBeNull();
  expect(borrowedFor()!.value).toBe("");
  add();
  expect(latest.transactions[0]).toMatchObject({ bucket: "TRANSFER", amount: 25, category: "transport", description: "DAD for Fuel" });
  expect(latest.transactions[0].borrowedForDebtId).toBeUndefined();
});

it("Record as a loan, no debt named: a Transfer with A new debt", () => {
  open();
  toggle("Income");
  amount("200");
  desc("Loan from Dad");
  fireEvent.click(screen.getByRole("button", { name: "Record as a loan" }));
  expect(writes).toBe(0);
  expect(tileOn("Transfer").getAttribute("aria-pressed")).toBe("true");
  expect(borrowedFor()!.value).toBe("new");
  add();
  expect(latest.debts.map((d) => d.name)).toEqual(["Visa", "Loan from Dad"]);
  expect(latest.transactions[0]).toMatchObject({ bucket: "TRANSFER", amount: 200, borrowedForDebtId: latest.debts[1].id });
});

it("Record as a loan, the description names a debt: that debt is picked", () => {
  open();
  toggle("Income");
  amount("900");
  desc("Visa");
  fireEvent.click(screen.getByRole("button", { name: "Record as a loan" }));
  expect(borrowedFor()!.value).toBe("d1");
});

it("Keep as income: the question goes until the form is cleared, and the entry is Income", () => {
  open();
  toggle("Income");
  amount("40");
  desc("Refund");
  fireEvent.click(screen.getByRole("button", { name: "Keep as income" }));
  expect(question()).toBeNull();
  desc("Refund from the shop");
  expect(question()).toBeNull();
  add();
  expect(latest.transactions[0]).toMatchObject({ bucket: "INCOME", amount: 40 });
  toggle("Income");
  desc("Refund");
  expect(question()).toBeTruthy();
});
