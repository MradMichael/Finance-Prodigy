// TODO 152, PR A (AUDIT 2.4.203): a row whose figure is missing (stored as null) says "Amount missing", never $0, null or NaN.
// Its edit sheet starts with that box empty; saving the row's other fields leaves the figure missing. Edit debt: a balance
// typed for a debt whose balance is missing becomes its opening balance (what's been paid to it added), with no correction
// entry, and one line says so (the owner's addition, 2026-12-01).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useState, type ReactElement } from "react";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import InputPanel from "./InputPanel";
import EditDebtSheet from "./EditDebtSheet";
import EditGoalSheet from "./EditGoalSheet";
import EditRecurringSheet from "./EditRecurringSheet";
import RecurringScreen from "./screens/RecurringScreen";
import DebtsScreen from "./screens/DebtsScreen";
import TripsScreen from "./screens/TripsScreen";
import StatisticsScreen from "./screens/StatisticsScreen";
import { ThemeProvider } from "../contexts/ThemeContext";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, derivedDebtBalance, type LocalFinancials, type StoredDebt, type StoredGoal, type StoredRecurring } from "../lib/localData";

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 11, 2, 12, 0), shouldAdvanceTime: true }); vi.spyOn(window, "confirm").mockReturnValue(true); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const AT = "2026-11-20T09:00:00.000Z";
const LOAN = { id: "d1", name: "Birch loan", openingBalance: null, balance: null, apr: null, minPayment: null, currency: "USD", createdAt: AT, updatedAt: AT } as unknown as StoredDebt;
const BIKE = { id: "g1", name: "Cedar bike", emoji: "B", targetAmount: null, currentAmount: 0, openingAmount: 100, currency: "USD", targetDate: "2027-03-01", createdAt: AT, updatedAt: AT } as unknown as StoredGoal;
const RENT = { id: "r1", name: "Dune rent", emoji: "R", amount: null, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: "2026-06-15", endDate: null, totalAmount: null, createdAt: AT, updatedAt: AT } as unknown as StoredRecurring;
const base = (o: object = {}) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, cards: [], transactions: [], recurringModelNoticeSeen: true, ...o }) as unknown as LocalFinancials;
const BAD = /\$0(?![.\d,])|\$0\.00|L£0(?![\d,])|null|NaN|undefined|Infinity/;

function Panel({ initial }: { initial: LocalFinancials }) {
  const [d, setD] = useState(initial);
  return <InputPanel financials={d} dashData={computeDashboard(d)} onChange={setD} onEdit={vi.fn()} onPay={vi.fn()} />;
}
function manage(section: RegExp, d: LocalFinancials) {
  render(<Panel initial={d} />);
  fireEvent.click(screen.getByRole("button", { name: /Manage/ }));
  fireEvent.click(screen.getByRole("button", { name: section }));
}
const rowOf = (name: string) => screen.getAllByText(new RegExp(name))[0].closest<HTMLElement>("div.rounded-xl")!;

describe("the row says so", () => {
  it("Other Assets: each currency", () => {
    manage(/Other Assets/, base({ assets: [{ id: "a1", name: "Amber car", value: null, currency: "USD", createdAt: AT }, { id: "a2", name: "Lira flat", value: null, currency: "LBP", createdAt: AT }, { id: "a3", name: "Old bike", value: 0, currency: "USD", createdAt: AT }] }));
    for (const n of ["Amber car", "Lira flat"]) { expect(rowOf(n).textContent).toContain("Amount missing"); expect(rowOf(n).textContent).not.toMatch(BAD); }
    expect(rowOf("Old bike").textContent).toContain("$0"); // a typed 0 is a 0
  });
  it("Recurring Payments: the amount and its monthly figure", () => {
    manage(/Recurring Payments/, base({ recurring: [RENT] }));
    const row = rowOf("Dune rent");
    expect(row.textContent).toContain("Amount missing");
    expect(row.textContent).not.toMatch(BAD);
    expect(within(row).queryByRole("button", { name: /Confirm|paid|extra/i })).toBeNull();
  });
  it("Debts (My Finances): APR and minimum", () => {
    manage(/Debts/, base({ debts: [{ ...LOAN, openingBalance: 900, balance: 900 }] }));
    const row = rowOf("Birch loan");
    expect(row.textContent).toContain("APR: Amount missing");
    expect(row.textContent).toContain("minimum: Amount missing");
    expect(row.textContent).not.toMatch(/null|NaN|undefined|Infinity|min \$?0/);
  });
  it("Debts screen: APR, minimum and interest", () => {
    const d = base({ debts: [{ ...LOAN, openingBalance: 900, balance: 900 }] });
    render(<ThemeProvider><DebtsScreen financials={d} dashData={computeDashboard(d)} onEdit={vi.fn()} onPay={vi.fn()} {...({} as object)} /></ThemeProvider>);
    expect(document.body.textContent).toContain("APR Amount missing");
    expect(document.body.textContent).toContain("Min payment Amount missing");
    expect(document.body.textContent).toContain("Monthly interest Amount missing");
    expect(document.body.textContent).not.toMatch(/null|NaN|undefined|Infinity/);
  });
  it("Recurring screen: the row, and nothing to confirm", () => {
    const d = base({ recurring: [RENT] });
    render(<ThemeProvider><RecurringScreen financials={d} onChange={vi.fn()} onEdit={vi.fn()} renewals={computeDashboard(d).upcomingRenewals} onConfirm={vi.fn()} /></ThemeProvider>);
    expect(document.body.textContent).toContain("Amount missing");
    expect(document.body.textContent).not.toMatch(/null|NaN|undefined|Infinity/);
    expect(screen.queryByText(/Is it paid/)).toBeNull();
  });
  it("Statistics: nothing planned from a missing amount", () => {
    const d = base({ recurring: [{ ...RENT, startDate: "2026-11-05" }, { ...RENT, id: "r2", name: "Elm gym", amount: 40, startDate: "2026-11-06" }] });
    render(<ThemeProvider><StatisticsScreen financials={d} dashData={computeDashboard(d)} /></ThemeProvider>);
    expect(document.body.textContent).toContain("Elm gym");
    expect(document.body.textContent).not.toContain("Dune rent");
  });
  it("Trips: a lira entry of the trip (it stopped the screen)", () => {
    const d = base({ trips: [{ id: "t1", name: "Fir trip", startDate: "2026-11-28", endDate: "2026-12-05", budgetUSD: 100, createdAt: AT, updatedAt: AT }], transactions: [{ id: "x1", amount: null, currency: "LBP", lbpRateAtEntry: 89_500, bucket: "WANTS", description: "Gum", date: "2026-12-01", paymentMethod: "cash", tripId: "t1", createdAt: AT, updatedAt: AT }, { id: "x2", amount: null, currency: "LBP", bucket: "WANTS", description: "Kebab", date: "2026-12-01", paymentMethod: "cash", createdAt: AT, updatedAt: AT }] });
    render(<ThemeProvider><TripsScreen financials={d} onChange={vi.fn()} /></ThemeProvider>);
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    // PR B3a: the trip's line names Gum too, so the row is the one in a list item.
    expect(screen.getAllByText(/Gum/).map((e) => e.closest("li")).find(Boolean)!.textContent).toContain("Amount missing");
    expect(document.body.textContent).toContain("Not counted, amount missing: Gum (01/12/2026).");
    expect(document.body.textContent).not.toMatch(/null|NaN|undefined|Infinity/);
  });
});

describe("its sheet starts with the box empty, and saving the rest leaves it missing", () => {
  function sheet(el: (d: LocalFinancials, change: (d: LocalFinancials) => void) => ReactElement, initial: LocalFinancials) {
    const writes: LocalFinancials[] = [];
    function H() { const [d, setD] = useState(initial); return <ThemeProvider>{el(d, (x) => { writes.push(x); setD(x); })}</ThemeProvider>; }
    render(<H />);
    return writes;
  }
  const box = (id: string) => document.getElementById(id) as HTMLInputElement;
  it("Edit debt", () => {
    const writes = sheet((d, c) => <EditDebtSheet debt={d.debts[0]} financials={d} onChange={c} onClose={vi.fn()} />, base({ debts: [LOAN] }));
    expect([box("edit-debt-balance").value, box("edit-debt-apr").value, box("edit-debt-min").value]).toEqual(["", "", ""]);
    // A number box clears text that isn't a number by itself (browsers warn in the console); what the sheet gave it is the
    // value attribute React wrote, which must be empty, never "null" (TODO 152, the owner's question 3).
    expect(box("edit-debt-apr").getAttribute("value")).toBe("");
    fireEvent.change(box("edit-debt-name"), { target: { value: "Birch loan 2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(writes).toHaveLength(1);
    expect(writes[0].debts[0]).toMatchObject({ name: "Birch loan 2", openingBalance: null, apr: null, minPayment: null });
    expect(writes[0].transactions).toEqual([]);
  });
  it("Edit goal: no target, so Save needs one; typed, it's set", () => {
    const writes = sheet((d, c) => <EditGoalSheet goal={d.goals[0]} financials={d} onChange={c} onClose={vi.fn()} />, base({ goals: [BIKE] }));
    expect(box("edit-goal-target").value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(writes).toEqual([]);
    fireEvent.change(box("edit-goal-target"), { target: { value: "900" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(writes[0].goals[0]).toMatchObject({ targetAmount: 900, currentAmount: 0 });
  });
  it("Edit recurring: no amount, so Save needs one", () => {
    const writes = sheet((d, c) => <EditRecurringSheet recurring={d.recurring[0]} financials={d} onChange={c} onClose={vi.fn()} />, base({ recurring: [RENT] }));
    expect(box("edit-rec-amount").value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(writes).toEqual([]);
  });

  describe("Edit debt: a balance typed for a debt whose balance is missing", () => {
    const PAID = { id: "p1", amount: 200, currency: "USD", bucket: "NEEDS", description: "Payment", date: "2026-11-25", paymentMethod: "cash", debtId: "d1", createdAt: AT, updatedAt: AT };
    it("with nothing paid: becomes its opening balance, with no correction entry, and the line says so", () => {
      const writes = sheet((d, c) => <EditDebtSheet debt={d.debts[0]} financials={d} onChange={c} onClose={vi.fn()} />, base({ debts: [LOAN] }));
      expect(screen.getByText("The balance you type becomes this debt's opening balance. No correction entry is added.")).toBeTruthy();
      expect(screen.queryByText(/Paid off|saved as a correction/)).toBeNull(); // its balance reads 0 until PR B: not the paid-off line
      expect(box("edit-debt-balance").getAttribute("aria-describedby")).toContain("edit-debt-opening-line");
      fireEvent.change(box("edit-debt-balance"), { target: { value: "1000" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(writes[0].debts[0]).toMatchObject({ openingBalance: 1000, balance: 1000 });
      expect(writes[0].transactions).toEqual([]);
      expect(derivedDebtBalance(writes[0].debts[0], writes[0].transactions, writes[0])).toBe(1000);
    });
    it("with $200 paid: what's paid is added, so the balance is what was typed", () => {
      const writes = sheet((d, c) => <EditDebtSheet debt={d.debts[0]} financials={d} onChange={c} onClose={vi.fn()} />, base({ debts: [LOAN], transactions: [PAID] }));
      expect(screen.getByText("The balance you type, plus the $200.00 already paid, becomes this debt's opening balance. No correction entry is added.")).toBeTruthy();
      fireEvent.change(box("edit-debt-balance"), { target: { value: "1000" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(writes[0].debts[0]).toMatchObject({ openingBalance: 1200 });
      expect(writes[0].transactions).toEqual([PAID]);
      expect(derivedDebtBalance(writes[0].debts[0], writes[0].transactions, writes[0])).toBe(1000);
    });
    it("a debt with a balance: no line, and a correction entry, as before", () => {
      const writes = sheet((d, c) => <EditDebtSheet debt={d.debts[0]} financials={d} onChange={c} onClose={vi.fn()} />, base({ debts: [{ ...LOAN, openingBalance: 900, balance: 900, apr: 5, minPayment: 20 }] }));
      expect(screen.queryByText(/opening balance/)).toBeNull();
      fireEvent.change(box("edit-debt-balance"), { target: { value: "800" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(writes[0].debts[0].openingBalance).toBe(900);
      expect(writes[0].transactions).toHaveLength(1);
    });
  });
});

it("a goal whose target is missing: My Finances offers nothing to add to it until it's edited (TODO 152, PR B, M3)", () => {
  manage(/Goals/, base({ goals: [BIKE] }));
  expect(screen.queryByRole("button", { name: "Add to this goal" })).toBeNull();
  expect(screen.getByRole("button", { name: "Edit goal" })).toBeTruthy();
});
