// TODO 150 (AUDIT 2.4.201; owner: "so every amount box is covered"). In every form that saves an amount, each box in turn
// holds something that isn't a number (a lone ".", and 309 digits, which read as infinity), saved without leaving the box
// (Enter, or a press that comes first). An amount that isn't a number is an empty box: where an empty box blocks, nothing is
// saved; where it means something, it means that. Nothing not-a-number is ever written.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useState, type ReactNode } from "react";
import { render, screen, fireEvent, cleanup, within, waitFor } from "@testing-library/react";
import InputPanel from "./InputPanel";
import EditDebtSheet from "./EditDebtSheet";
import EditGoalSheet from "./EditGoalSheet";
import EditAssetSheet from "./EditAssetSheet";
import EditRecurringSheet from "./EditRecurringSheet";
import EditTransactionSheet from "./EditTransactionSheet";
import PayDebtSheet from "./PayDebtSheet";
import CloseCycleModal from "./CloseCycleModal";
import ForeignCashPanel from "./ForeignCashPanel";
import ImportStatement from "./ImportStatement";
import GoalsScreen from "./screens/GoalsScreen";
import BalanceCheckScreen from "./screens/BalanceCheckScreen";
import TripsScreen from "./screens/TripsScreen";
import WishlistScreen from "./screens/WishlistScreen";
import { NEW_DEBT } from "../lib/borrowedFor";
import { ThemeProvider } from "../contexts/ThemeContext";
import { computeDashboard } from "../lib/computeDashboard";
import { buildExchange, buildForeignEntry } from "../lib/foreignCash";
import { DEFAULT_DATA, type LocalFinancials, type StoredCard, type StoredDebt, type StoredGoal, type StoredRecurring, type StoredTransaction, type TrackedBalance } from "../lib/localData";
import { parseNeoStatement, type ParseResult } from "../lib/statementImport/neoBankAudiParser";

vi.mock("../lib/statementImport/pdfText", async (o) => ({ ...(await o<typeof import("../lib/statementImport/pdfText")>()), extractPositionedText: vi.fn(async () => []) }));
vi.mock("../lib/statementImport/neoBankAudiParser", async (o) => ({ ...(await o<typeof import("../lib/statementImport/neoBankAudiParser")>()), parseNeoStatement: vi.fn(), guessAccountLast4: vi.fn(() => "4242") }));

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 11, 1, 12, 0), shouldAdvanceTime: true }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const CARD: StoredCard = { id: "c1", type: "Other", last4: "4242", label: "NEO USD" };
const DEBT = { id: "d1", name: "Car loan", openingBalance: 5000, balance: 5000, apr: 9, minPayment: 150, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z" } as StoredDebt;
const GOAL = { id: "g1", name: "Laptop", emoji: "L", targetAmount: 1200, currentAmount: 0, openingAmount: 100, currency: "USD", targetDate: "2027-03-01", createdAt: "2026-05-01T09:00:00.000Z" } as StoredGoal;
const REC = { id: "r1", name: "Uni", emoji: "U", amount: 750, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: "2026-06-01", endDate: null, totalAmount: null, createdAt: "2026-06-01T00:00:00.000Z" } as StoredRecurring;
const CASH: TrackedBalance = { id: "cash", name: "Wallet", paymentMethod: "cash", currency: "USD", startingBalance: 120, startingDate: "2026-11-01" };
const EXCH = { ...buildExchange({ date: "2026-10-03", paid: 500, paidCurrency: "USD", from: { paymentMethod: "cash" }, code: "EUR", received: 460, description: "Exchange to EUR" }, 89_500), id: "x1", createdAt: "2026-10-03T09:00:00.000Z" };
const DINNER = { ...buildForeignEntry({ kind: "spend", code: "EUR", amount: 40, date: "2026-10-05", description: "Dinner", category: "dining" }, new Date("2026-10-05T20:00:00.000Z")), id: "fe1" };
const ROW = { id: "tx1", amount: 100, currency: "USD", bucket: "NEEDS", description: "Groceries", date: "2026-11-20", paymentMethod: "cash", efAmount: -40, createdAt: "2026-11-20T09:00:00.000Z", updatedAt: "2026-11-20T09:00:00.000Z" } as StoredTransaction;
const CORRECTION = { ...ROW, id: "tx2", amount: 0, efAmount: undefined, debtId: "d1", debtAdjustment: 300, description: "Debt correction" } as StoredTransaction;
const base = (o: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, emergencyFundOpeningBalance: 500, emergencyFundBalance: 500, cards: [CARD], transactions: [], ...o }) as LocalFinancials;

/** Where in the data a number isn't one. */
function notNumbers(v: unknown, at = ""): string[] {
  if (typeof v === "number") return Number.isFinite(v) ? [] : [`${at} = ${v}`];
  if (v && typeof v === "object") return Object.entries(v).flatMap(([k, x]) => notNumbers(x, at ? `${at}.${k}` : k));
  return [];
}
let data: LocalFinancials;
let writes: LocalFinancials[];
const write = (d: LocalFinancials) => { writes.push(d); };
/** A screen on live data: what it writes is what it then shows. */
function live(initial: LocalFinancials, screenOf: (d: LocalFinancials, change: (d: LocalFinancials) => void) => ReactNode) {
  data = initial; writes = [];
  function Page() {
    const [d, setD] = useState(initial);
    data = d;
    return <ThemeProvider>{screenOf(d, (x) => { write(x); setD(x); })}</ThemeProvider>;
  }
  return render(<Page />);
}
const el = (id: string) => document.getElementById(id) as HTMLInputElement;
const type = (id: string, v: string) => fireEvent.change(el(id), { target: { value: v } });
const typeIn = (box: HTMLElement, v: string) => fireEvent.change(box, { target: { value: v } });
const setDate = (id: string, iso: string) => fireEvent.change(el(id).parentElement!.querySelector('input[type="date"]')!, { target: { value: iso } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const toggle = (text: string) => fireEvent.click(screen.getAllByRole("button").find((b) => b.getAttribute("aria-pressed") !== null && b.textContent?.includes(text))!);
const panel = (o: Partial<LocalFinancials> = {}) => live(base(o), (d, change) => <InputPanel financials={d} dashData={computeDashboard(d)} onChange={change} onEdit={vi.fn()} onPay={vi.fn()} />);
function manage(section: RegExp, o: Partial<LocalFinancials> = {}) { panel(o); press(/Manage/); press(section); }
const close = vi.fn();

const REFUSED = "refused" as const;
type Case = [box: string, save: (text: string) => void | Promise<void>, then: typeof REFUSED | ((d: LocalFinancials) => void)];
const CASES: Case[] = [
  ["New asset, Value", (t) => { manage(/Other Assets/); type("new-asset-name", "Car"); type("new-asset-value", t); press("+ Add asset"); }, REFUSED],
  ["New goal, Target", (t) => { manage(/Goals/); type("new-goal-name", "Bike"); type("new-goal-target", t); setDate("new-goal-date", "2027-03-01"); press("+ Add goal"); }, REFUSED],
  ["New goal, Saved", (t) => { manage(/Goals/); type("new-goal-name", "Bike"); type("new-goal-target", "900"); type("new-goal-saved", t); setDate("new-goal-date", "2027-03-01"); press("+ Add goal"); }, (d) => expect(d.goals[0]).toMatchObject({ targetAmount: 900, openingAmount: 0 })],
  ["Add to this goal", (t) => { manage(/Goals/, { goals: [GOAL] }); press("Add to this goal"); typeIn(screen.getByPlaceholderText("Amount"), t); press("Save"); }, REFUSED],
  ["New debt, Balance", (t) => { manage(/Debts/); type("new-debt-name", "Loan"); type("new-debt-balance", t); press("+ Add debt"); }, REFUSED],
  ["New debt, Balance, with the money received", (t) => { manage(/Debts/); type("new-debt-name", "Loan"); type("new-debt-balance", t); fireEvent.change(el("new-debt-received"), { target: { value: "cash" } }); press("+ Add debt"); }, REFUSED],
  ["New debt, Min/mo", (t) => { manage(/Debts/); type("new-debt-name", "Loan"); type("new-debt-balance", "900"); type("new-debt-min", t); press("+ Add debt"); }, (d) => expect(d.debts[0]).toMatchObject({ openingBalance: 900, minPayment: 0 })],
  ["New debt, APR", (t) => { manage(/Debts/); type("new-debt-name", "Loan"); type("new-debt-balance", "900"); el("new-debt-apr").type = "text"; type("new-debt-apr", t); press("+ Add debt"); }, (d) => expect(d.debts[0]).toMatchObject({ openingBalance: 900, apr: 0 })],
  ["New recurring, Amount", (t) => { manage(/Recurring/); type("new-rec-name", "Rent"); type("new-rec-amount", t); setDate("new-rec-start", "2026-12-01"); press("+ Add recurring"); }, REFUSED],
  ["New recurring, Total", (t) => { manage(/Recurring/); type("new-rec-name", "Rent"); type("new-rec-amount", "500"); setDate("new-rec-start", "2026-12-01"); press(/By amount/); typeIn(screen.getByPlaceholderText(/Total amount/), t); press("+ Add recurring"); }, (d) => expect(d.recurring[0]).toMatchObject({ amount: 500, totalAmount: null })],
  ["Extra payment", (t) => { manage(/Recurring/, { recurring: [{ ...REC, paymentMethod: "cash" }] }); press(/extra/); typeIn(screen.getByPlaceholderText("Extra amount"), t); press("Log"); }, REFUSED],
  ["Transfer, Amount", (t) => { manage(/Transfer/); fireEvent.click(screen.getAllByRole("button", { name: /Other/ }).at(-1)!); type("new-transfer-amount", t); press("⇄ Transfer"); }, REFUSED],
  ["Entry, Amount", (t) => { panel(); toggle("Wants"); type("tx-amount", t); press("+ Add entry"); }, REFUSED],
  ["Entry, paid from the safety net", (t) => { panel(); toggle("Wants"); type("tx-amount", "80"); press(/Pay this from Safety net/); typeIn(screen.getByPlaceholderText(/Full amount/), t); press("+ Add entry"); }, (d) => expect(d.transactions[0]).toMatchObject({ amount: 80, efAmount: -80 })],
  ["Entry, added to the safety net", (t) => { panel(); toggle("Savings"); type("tx-amount", "80"); press(/Also add to Safety net/); typeIn(screen.getByPlaceholderText(/Full amount/), t); press("+ Add entry"); }, (d) => expect(d.transactions[0]).toMatchObject({ amount: 80, efAmount: 80 })],
  ["Split entry, dollars", (t) => { panel(); toggle("Wants"); press(/Split/i); type("tx-split-usd", t); type("tx-split-lbp", "895000"); press("+ Add entry"); }, REFUSED],
  ["Split entry, lira", (t) => { panel(); toggle("Wants"); press(/Split/i); type("tx-split-usd", "10"); type("tx-split-lbp", t); press("+ Add entry"); }, REFUSED],
  ["Edit debt, Min/mo", (t) => { live(base({ debts: [DEBT] }), (d, c) => <EditDebtSheet debt={d.debts[0]} financials={d} onChange={c} onClose={close} />); type("edit-debt-min", t); press("Save"); }, (d) => expect(d.debts[0]).toMatchObject({ openingBalance: 5000, minPayment: 0 })],
  ["Edit debt, Balance", (t) => { live(base({ debts: [DEBT] }), (d, c) => <EditDebtSheet debt={d.debts[0]} financials={d} onChange={c} onClose={close} />); type("edit-debt-name", "Car loan (BLOM)"); el("edit-debt-balance").type = "text"; type("edit-debt-balance", t); press("Save"); }, (d) => { expect(d.transactions).toEqual([]); expect(d.debts[0].name).toBe("Car loan (BLOM)"); }], // TODO 151: the balance no change, the name saved
  ["Edit debt, APR", (t) => { live(base({ debts: [DEBT] }), (d, c) => <EditDebtSheet debt={d.debts[0]} financials={d} onChange={c} onClose={close} />); el("edit-debt-apr").type = "text"; type("edit-debt-apr", t); press("Save"); }, (d) => expect(d.debts[0].apr).toBe(0)],
  ["Edit goal, Target", (t) => { live(base({ goals: [GOAL] }), (d, c) => <EditGoalSheet goal={d.goals[0]} financials={d} onChange={c} onClose={close} />); type("edit-goal-target", t); press("Save"); }, REFUSED],
  ["Edit asset, Value", (t) => { live(base({ assets: [{ id: "a1", name: "Car", value: 10000, currency: "USD", createdAt: "2026-09-15T09:00:00.000Z" }] } as Partial<LocalFinancials>), (d, c) => <EditAssetSheet asset={d.assets[0]} financials={d} onChange={c} onClose={close} />); type("edit-asset-name", "Old car"); type("edit-asset-value", t); press("Save"); }, (d) => expect(d.assets[0]).toMatchObject({ name: "Old car", value: 10000 })], // TODO 145: the value no change, the name saved
  ["Edit goal, Saved", (t) => { live(base({ goals: [GOAL] }), (d, c) => <EditGoalSheet goal={d.goals[0]} financials={d} onChange={c} onClose={close} />); type("edit-goal-name", "New bike"); type("edit-goal-saved", t); press("Save"); }, (d) => { expect(d.transactions).toEqual([]); expect(d.goals[0].name).toBe("New bike"); }], // TODO 151: Saved no change, the name saved
  ["Edit recurring, Amount", (t) => { live(base({ recurring: [REC] }), (d, c) => <EditRecurringSheet recurring={d.recurring[0]} financials={d} onChange={c} onClose={close} />); type("edit-rec-amount", t); press("Save"); }, REFUSED],
  ["Edit recurring, Total", (t) => { live(base({ recurring: [{ ...REC, totalAmount: 900 }] }), (d, c) => <EditRecurringSheet recurring={d.recurring[0]} financials={d} onChange={c} onClose={close} />); typeIn(screen.getByPlaceholderText(/Total amount/), t); press("Save"); }, (d) => expect(d.recurring[0]).toMatchObject({ amount: 750, totalAmount: null })],
  ["Edit entry, Amount", (t) => { live(base({ transactions: [ROW] }), (d, c) => <EditTransactionSheet transaction={d.transactions[0]} financials={d} onChange={c} onClose={close} />); type("edit-tx-amount", t); press("Save"); }, REFUSED],
  ["Edit entry, safety net", (t) => { live(base({ transactions: [ROW] }), (d, c) => <EditTransactionSheet transaction={d.transactions[0]} financials={d} onChange={c} onClose={close} />); typeIn(screen.getByText("Emergency fund").closest("div.rounded-lg")!.querySelector("input")!, t); press("Save"); }, (d) => expect(d.transactions[0]).toMatchObject({ amount: 100, efAmount: 0 })],
  ["Edit entry, debt correction", (t) => { live(base({ debts: [DEBT], transactions: [CORRECTION] }), (d, c) => <EditTransactionSheet transaction={d.transactions[0]} financials={d} onChange={c} onClose={close} />); typeIn(screen.getByText("Debt correction", { selector: "p" }).closest("div.rounded-lg")!.querySelector("input")!, t); press("Save"); }, (d) => expect(d.transactions[0].debtAdjustment! + 0).toBe(0)],
  ["Edit entry, foreign cash", (t) => { live(base({ transactions: [EXCH] }), (d, c) => <EditTransactionSheet transaction={d.transactions[0]} financials={d} onChange={c} onClose={close} />); type("edit-tx-fx", t); press("Save"); }, REFUSED],
  ["Pay debt, Amount", (t) => { live(base({ debts: [DEBT] }), (d, c) => <PayDebtSheet debt={d.debts[0]} financials={d} onChange={c} onClose={close} />); type("pay-debt-amount", t); press("Save"); }, REFUSED],
  ["Pay debt, from the safety net", (t) => { live(base({ debts: [DEBT] }), (d, c) => <PayDebtSheet debt={d.debts[0]} financials={d} onChange={c} onClose={close} />); type("pay-debt-amount", "80"); press(/Pay this from Safety net/); typeIn(screen.getByPlaceholderText(/Full amount/), t); press("Save"); }, (d) => expect(d.transactions[0]).toMatchObject({ amount: 80, efAmount: -80 })],
  ["Goals, custom amount, Pay", (t) => { const box = goalBox(); typeIn(box, t); press("Pay"); }, REFUSED],
  ["Goals, custom amount, Enter", (t) => { const box = goalBox(); typeIn(box, t); fireEvent.keyDown(box, { key: "Enter" }); }, REFUSED],
  ["New tracked balance", (t) => { balances([]); type("new-tb-name", "Wallet"); type("new-tb-balance", t); press("+ Track this balance"); }, REFUSED],
  ["Check-in, dollars", (t) => { balances([CASH]); typeIn(screen.getByPlaceholderText("What you have now"), t); press("Update"); }, REFUSED],
  ["Check-in, lira", (t) => { balances([CASH]); typeIn(screen.getByPlaceholderText("What you have now"), "50"); typeIn(screen.getByPlaceholderText("Lira you have now (L£)"), t); press("Update"); }, REFUSED],
  ["Check-in, dollars, with lira", (t) => { balances([CASH]); typeIn(screen.getByPlaceholderText("What you have now"), t); typeIn(screen.getByPlaceholderText("Lira you have now (L£)"), "895000"); press("Update"); }, REFUSED],
  ["Wishlist, Price", (t) => { live(base(), (d, c) => <WishlistScreen financials={d} onChange={c} {...({} as { onNavigate: () => void })} />); type("wish-name", "Stool"); type("wish-price", t); press("+ Add to wishlist"); }, REFUSED],
  ["New trip, Budget", (t) => { trips(); tripForm(); type("trip-budget", t); press("Save trip"); }, (d) => expect(d.trips!.at(-1)).toMatchObject({ name: "Rome", budgetUSD: 0 })],
  ["New trip, a category's budget", (t) => { trips(); tripForm(); press("Add a category budget"); type("trip-cat-0", "dining"); type("trip-cat-amount-0", t); press("Save trip"); }, (d) => expect(d.trips!.at(-1)!.categoryBudgetsUSD).toBeUndefined()],
  ["Exchange, paid", (t) => { const f = fx("Record an exchange"); typeIn(f.getByLabelText("Amount paid"), t); typeIn(f.getByLabelText("Amount received"), "460"); fireEvent.click(f.getByRole("button", { name: "Save exchange" })); }, REFUSED],
  ["Exchange, received", (t) => { const f = fx("Record an exchange"); typeIn(f.getByLabelText("Amount paid"), "500"); typeIn(f.getByLabelText("Amount received"), t); fireEvent.click(f.getByRole("button", { name: "Save exchange" })); }, REFUSED],
  ["Spend from foreign cash", (t) => { const f = fx("Spend from foreign cash"); typeIn(f.getByLabelText("Amount"), t); typeIn(f.getByLabelText("Description"), "Tea"); fireEvent.click(f.getByRole("button", { name: "Save spend" })); }, REFUSED],
  ["Change back, given", (t) => { const f = fx("Change back"); typeIn(f.getByLabelText("Amount changed back"), t); typeIn(f.getByLabelText("Amount received"), "105"); fireEvent.click(f.getByRole("button", { name: "Save change-back" })); }, REFUSED],
  ["Change back, received", (t) => { const f = fx("Change back"); typeIn(f.getByLabelText("Amount changed back"), "100"); typeIn(f.getByLabelText("Amount received"), t); fireEvent.click(f.getByRole("button", { name: "Save change-back" })); }, REFUSED],
  ["Cash received", (t) => { const f = fx("Cash received"); typeIn(f.getByLabelText("Amount"), t); typeIn(f.getByLabelText("Description"), "Ana"); fireEvent.click(f.getByRole("button", { name: "Save cash received" })); }, REFUSED],
  ["Edit a foreign cash entry", (t) => {
    live(base({ transactions: [EXCH], foreignEntries: [DINNER] }), (d, c) => <ForeignCashPanel financials={d} onChange={c} />);
    const line = within(screen.getByRole("region", { name: "EUR cash" })).getAllByRole("listitem").find((li) => li.textContent!.includes("Dinner"))!;
    fireEvent.click(within(line).getByRole("button", { name: "Edit entry" }));
    const f = within(screen.getByRole("form", { name: "Edit entry" }));
    typeIn(f.getByLabelText("Amount"), t); fireEvent.click(f.getByRole("button", { name: "Save changes" }));
  }, REFUSED],
];
function goalBox() {
  live(base({ goals: [GOAL] }), (d, c) => <GoalsScreen dashData={computeDashboard(d)} financials={d} onChange={c} onEdit={vi.fn()} />);
  press(/Add payment/);
  return screen.getByPlaceholderText(/Custom amount/);
}
const balances = (trackedBalances: TrackedBalance[]) => live(base({ trackedBalances }), (d, c) => <BalanceCheckScreen financials={d} dashData={computeDashboard(d)} onChange={c} />);
const trips = () => live(base(), (d, c) => <TripsScreen financials={d} onChange={c} />);
function tripForm() { type("trip-name", "Rome"); setDate("trip-start-day", "2026-12-10"); setDate("trip-end-day", "2026-12-12"); }
function fx(form: string) {
  live(base({ transactions: [EXCH], foreignEntries: [DINNER] }), (d, c) => <ForeignCashPanel financials={d} onChange={c} />);
  press(form);
  return within(screen.getByRole("form", { name: form }));
}

describe.each([["a lone \".\"", "."], ["309 digits", "9".repeat(309)]])("%s, saved without leaving the box", (_what, text) => {
  it.each(CASES)("%s", async (_box, save, then) => {
    close.mockReset();
    await save(text);
    for (const w of writes) expect(notNumbers(w)).toEqual([]);
    if (then === REFUSED) { expect(writes).toEqual([]); expect(close).not.toHaveBeenCalled(); }
    else { expect(writes).toHaveLength(1); then(data); }
  });
});

// The same steps with a real amount do save: none of the cases above passes because its steps don't reach Save.
describe("the same steps with 600 save", () => {
  it.each(CASES)("%s", async (_box, save) => {
    await save("600");
    expect(writes.length).toBeGreaterThan(0);
    for (const w of writes) expect(notNumbers(w)).toEqual([]);
  });
});

describe("Add is off for an amount that isn't a number, as for an empty box", () => {
  const off = (name: string) => (screen.getByRole("button", { name }) as HTMLButtonElement).disabled;
  it.each([
    ["+ Add asset", () => { manage(/Other Assets/); type("new-asset-name", "Car"); return "new-asset-value"; }],
    ["+ Add goal", () => { manage(/Goals/); type("new-goal-name", "Bike"); setDate("new-goal-date", "2027-03-01"); return "new-goal-target"; }],
    ["+ Add debt", () => { manage(/Debts/); type("new-debt-name", "Loan"); return "new-debt-balance"; }],
    ["+ Add recurring", () => { manage(/Recurring/); type("new-rec-name", "Rent"); setDate("new-rec-start", "2026-12-01"); return "new-rec-amount"; }],
    ["+ Track this balance", () => { balances([]); type("new-tb-name", "Wallet"); return "new-tb-balance"; }],
    ["+ Add entry", () => { panel(); toggle("Wants"); return "tx-amount"; }],
  ] as [string, () => string][])("%s", (name, fill) => {
    const id = fill();
    expect(off(name)).toBe(true);
    for (const t of [".", "9".repeat(309)]) { type(id, t); expect(off(name)).toBe(true); }
    type(id, "50"); expect(off(name)).toBe(false);
  });
  it("Goals: Pay", () => {
    const box = goalBox();
    for (const t of [".", "9".repeat(309)]) { typeIn(box, t); expect(off("Pay")).toBe(true); }
    typeIn(box, "50"); expect(off("Pay")).toBe(false);
  });
  it("a 0 is still a value where it was one: an asset, a debt, a balance, a recurring payment", () => {
    for (const [name, fill] of [
      ["+ Add asset", () => { manage(/Other Assets/); type("new-asset-name", "Car"); return "new-asset-value"; }],
      ["+ Add debt", () => { manage(/Debts/); type("new-debt-name", "Loan"); return "new-debt-balance"; }],
      ["+ Add recurring", () => { manage(/Recurring/); type("new-rec-name", "Rent"); setDate("new-rec-start", "2026-12-01"); return "new-rec-amount"; }],
      ["+ Track this balance", () => { balances([]); type("new-tb-name", "Wallet"); return "new-tb-balance"; }],
    ] as [string, () => string][]) { const id = fill(); type(id, "0"); expect([name, off(name)]).toEqual([name, false]); cleanup(); }
  });
});

describe("no \"NaN\" on screen while it's typed", () => {
  it.each([
    ["a recurring amount", () => { manage(/Recurring/); type("new-rec-amount", "."); }],
    ["a recurring total", () => { manage(/Recurring/); type("new-rec-amount", "50"); press(/By amount/); typeIn(screen.getByPlaceholderText(/Total amount/), "."); }],
    ["a recurring amount, with a total", () => { manage(/Recurring/); press(/By amount/); typeIn(screen.getByPlaceholderText(/Total amount/), "900"); type("new-rec-amount", "."); }],
    ["a debt's payment", () => { live(base({ debts: [DEBT] }), (d, c) => <PayDebtSheet debt={d.debts[0]} financials={d} onChange={c} onClose={close} />); type("pay-debt-amount", "."); }],
    ["an exchange", () => { const f = fx("Record an exchange"); typeIn(f.getByLabelText("Amount paid"), "."); typeIn(f.getByLabelText("Amount received"), "460"); }],
    ["an entry", () => { panel(); toggle("Wants"); type("tx-amount", "."); }],
    ["money in", () => { panel(); toggle("Transfer"); type("tx-amount", "."); }],
    ["a split entry", () => { panel(); toggle("Wants"); press(/Split/i); type("tx-split-usd", "."); type("tx-split-lbp", "895000"); }],
  ])("%s", (_what, fill) => { fill(); expect(document.body.textContent).not.toMatch(/NaN|Infinity|∞ payments/); });
});

describe("the recurring form's estimate shows for a number only", () => {
  const estimates = () => document.body.textContent!.match(/≈ [^/]*(\/month|payments)/g) ?? [];
  it("the monthly figure", () => {
    manage(/Recurring/);
    for (const t of [".", "9".repeat(309)]) { type("new-rec-amount", t); expect(estimates()).toEqual([]); }
    type("new-rec-amount", "50"); expect(estimates()).toEqual(["≈ $50.00/month"]);
  });
  it("the number of payments", () => {
    manage(/Recurring/); type("new-rec-amount", "50"); press(/By amount/);
    const total = screen.getByPlaceholderText(/Total amount/);
    for (const t of [".", "9".repeat(309)]) { typeIn(total, t); expect(estimates()).toEqual(["≈ $50.00/month"]); }
    typeIn(total, "600"); expect(estimates()).toEqual(["≈ 12 payments · 12.0 months≈ $50.00/month"]);
  });
});

describe("the entry form's lines about the amount show for a number only", () => {
  it("\"This looks like your salary\"", () => {
    panel(); toggle("Income");
    for (const t of [".", "9".repeat(309)]) { type("tx-amount", t); expect(screen.queryByText(/This looks like your salary/)).toBeNull(); }
    type("tx-amount", "3000"); expect(screen.getByText(/This looks like your salary/)).toBeTruthy();
  });
  it("\"Adds a debt named Loan\"", () => {
    panel(); toggle("Transfer"); fireEvent.change(el("tx-borrowed-for"), { target: { value: NEW_DEBT } });
    for (const t of [".", "9".repeat(309)]) { type("tx-amount", t); expect(screen.queryByText(/Adds a debt named/)).toBeNull(); }
    type("tx-amount", "600"); expect(screen.getByText(/Adds a debt named Loan of \$600/)).toBeTruthy();
  });
});

describe("Close this cycle", () => {
  const onConfirm = vi.fn();
  const open = () => render(<ThemeProvider><CloseCycleModal cycleLabel="November 2026" rows={[{ tb: CASH, expectedAtClose: 120 }]} adjustmentRows={[{ key: "d1", name: "Car loan", currency: "USD", expected: 5000, hint: "Read it" }]} daysLate={0} rangeEnd="30/11/2026" reopenable lbpRateAtClose={89500} onCancel={vi.fn()} onConfirm={onConfirm} /></ThemeProvider>);
  const go = () => fireEvent.click(screen.getAllByRole("button").find((b) => /^Close/.test(b.textContent ?? "") && !b.getAttribute("aria-label"))!);
  beforeEach(() => onConfirm.mockReset());
  it.each([
    ["a lone \".\" in what it holds", () => { type("close-amt-cash", "."); }],
    ["309 digits in what it holds", () => { type("close-amt-cash", "9".repeat(309)); }],
    ["a lone \".\" in the lira", () => { type("close-amt-cash", "120"); typeIn(screen.getByPlaceholderText("Lira you have now (L£)"), "."); }],
    ["309 digits in the lira", () => { type("close-amt-cash", "120"); typeIn(screen.getByPlaceholderText("Lira you have now (L£)"), "9".repeat(309)); }],
    ["a lone \".\" in a debt's figure", () => { type("close-amt-cash", "120"); type("close-adj-d1", "."); }],
    ["309 digits in a debt's figure", () => { type("close-amt-cash", "120"); type("close-adj-d1", "9".repeat(309)); }],
  ])("%s: it can't be closed", (_w, fill) => { open(); fill(); go(); expect(onConfirm).not.toHaveBeenCalled(); expect(document.body.textContent).not.toMatch(/NaN|Infinity/); });
  it("with real figures it can", () => { open(); type("close-amt-cash", "120"); go(); expect(onConfirm).toHaveBeenCalledTimes(1); expect(notNumbers(onConfirm.mock.calls[0])).toEqual([]); });
});

describe("a statement's row", () => {
  async function imported(text: string) {
    vi.mocked(parseNeoStatement).mockReturnValue({ transactions: [{ date: "2026-11-03", description: "Bistro", amount: 46.8 }, { date: "2026-11-05", description: "Market", amount: 120 }], openingBalance: null, closingBalance: null, closingBalanceDate: null, unmatchedRefunds: [], skippedTransferCount: 0, unparsedAmountCount: 0, noRowsFound: false } as ParseResult);
    const onImport = vi.fn<(p: Partial<LocalFinancials>) => void>();
    const { container } = render(<ThemeProvider><ImportStatement financials={base()} onImport={onImport} onClose={vi.fn()} /></ThemeProvider>);
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(["%PDF"], "s.pdf", { type: "application/pdf" })] } });
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    await screen.findByRole("button", { name: "Import 2 transactions" });
    typeIn(screen.getAllByPlaceholderText("0.00")[0], text);
    fireEvent.click(screen.getByRole("button", { name: /^Import \d/ }));
    await waitFor(() => expect(onImport).toHaveBeenCalled());
    return onImport.mock.calls[0][0].transactions!;
  }
  it.each([["a lone \".\"", "."], ["309 digits", "9".repeat(309)]])("%s: that row is left out", async (_w, text) => {
    const rows = await imported(text);
    expect(rows.map((r) => r.amount)).toEqual([120]);
  });
});
