// TODO 152, PR C (owner: M8, M9). Every money box (TODO 150's list, amount-boxes.not-a-number.test.tsx, less the boxes that
// aren't money boxes: Edit debt's balance, the APRs), each in its own form, typed past its limit:
// - pressed without leaving the box (Add or Save, or Enter on Goals): nothing is saved, and the line under the box says the
//   most it takes ("The most this box takes is ..."), the box described by it (M9: off until the box is left and cut);
// - left: the box is cut to the most and the line says so ("Cut to ..., the most this box takes."); pressed then, nothing
//   past the most is ever written (the form may still refuse for its own reasons: a draw past what the fund holds).
// The close dialog's three boxes and a statement's row, the same.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useState, type ReactNode } from "react";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import InputPanel from "./InputPanel";
import EditDebtSheet from "./EditDebtSheet";
import EditGoalSheet from "./EditGoalSheet";
import EditAssetSheet from "./EditAssetSheet";
import EditRecurringSheet from "./EditRecurringSheet";
import EditTransactionSheet from "./EditTransactionSheet";
import PayDebtSheet from "./PayDebtSheet";
import CloseCycleModal from "./CloseCycleModal";
import ForeignCashPanel from "./ForeignCashPanel";
import GoalsScreen from "./screens/GoalsScreen";
import BalanceCheckScreen from "./screens/BalanceCheckScreen";
import TripsScreen from "./screens/TripsScreen";
import WishlistScreen from "./screens/WishlistScreen";
import { ThemeProvider } from "../contexts/ThemeContext";
import { computeDashboard } from "../lib/computeDashboard";
import { buildExchange, buildForeignEntry } from "../lib/foreignCash";
import { DEFAULT_DATA, type LocalFinancials, type StoredCard, type StoredDebt, type StoredGoal, type StoredRecurring, type StoredTransaction, type TrackedBalance, type StoredAsset } from "../lib/localData";
import ImportStatement from "./ImportStatement";
import { parseNeoStatement, type ParseResult } from "../lib/statementImport/neoBankAudiParser";

vi.mock("../lib/statementImport/pdfText", async (o) => ({ ...(await o<typeof import("../lib/statementImport/pdfText")>()), extractPositionedText: vi.fn(async () => []) }));
vi.mock("../lib/statementImport/neoBankAudiParser", async (o) => ({ ...(await o<typeof import("../lib/statementImport/neoBankAudiParser")>()), parseNeoStatement: vi.fn(), guessAccountLast4: vi.fn(() => "4242") }));

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 11, 1, 12, 0), shouldAdvanceTime: true }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

/** Past every box's limit (dollars 100,000,000; lira that times the rate), and a number (not TODO 150's 309 digits). */
const OVER = "9".repeat(20);
const PAST = /e\+20|99999999999999999999/;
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

let writes: LocalFinancials[];
function live(initial: LocalFinancials, screenOf: (d: LocalFinancials, change: (d: LocalFinancials) => void) => ReactNode) {
  writes = [];
  function Page() {
    const [d, setD] = useState(initial);
    return <ThemeProvider>{screenOf(d, (x) => { writes.push(x); setD(x); })}</ThemeProvider>;
  }
  return render(<Page />);
}
const el = (id: string) => document.getElementById(id) as HTMLInputElement;
const type = (id: string, v: string) => fireEvent.change(el(id), { target: { value: v } });
const typeIn = (box: HTMLElement, v: string) => { fireEvent.change(box, { target: { value: v } }); return box as HTMLInputElement; };
const setDate = (id: string, iso: string) => fireEvent.change(el(id).parentElement!.querySelector('input[type="date"]')!, { target: { value: iso } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const toggle = (text: string) => fireEvent.click(screen.getAllByRole("button").find((b) => b.getAttribute("aria-pressed") !== null && b.textContent?.includes(text))!);
const panel = (o: Partial<LocalFinancials> = {}) => live(base(o), (d, change) => <InputPanel financials={d} dashData={computeDashboard(d)} onChange={change} onEdit={vi.fn()} onPay={vi.fn()} />);
function manage(section: RegExp, o: Partial<LocalFinancials> = {}) { panel(o); press(/Manage/); press(section); }
const close = vi.fn();
/** The line the box is described by (the limit's), if any. */
const lineOf = (box: HTMLElement) => (box.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean)
  .map((id) => document.getElementById(id)?.textContent ?? "").find((t) => /^(The most this box takes is|Cut to) /.test(t)) ?? "";

type Case = [box: string, fill: (t: string) => HTMLInputElement, submit: (box: HTMLInputElement) => void];
const CASES: Case[] = [
  ["New asset, Value", (t) => { manage(/Other Assets/); type("new-asset-name", "Car"); return typeIn(el("new-asset-value"), t); }, () => press("+ Add asset")],
  ["New goal, Target", (t) => { manage(/Goals/); type("new-goal-name", "Bike"); const b = typeIn(el("new-goal-target"), t); setDate("new-goal-date", "2027-03-01"); return b; }, () => press("+ Add goal")],
  ["New goal, Saved", (t) => { manage(/Goals/); type("new-goal-name", "Bike"); type("new-goal-target", "900"); const b = typeIn(el("new-goal-saved"), t); setDate("new-goal-date", "2027-03-01"); return b; }, () => press("+ Add goal")],
  ["Add to this goal", (t) => { manage(/Goals/, { goals: [GOAL] }); press("Add to this goal"); return typeIn(screen.getByPlaceholderText("Amount"), t); }, () => press("Save")],
  ["New debt, Balance", (t) => { manage(/Debts/); type("new-debt-name", "Loan"); return typeIn(el("new-debt-balance"), t); }, () => press("+ Add debt")],
  ["New debt, Min/mo", (t) => { manage(/Debts/); type("new-debt-name", "Loan"); type("new-debt-balance", "900"); return typeIn(el("new-debt-min"), t); }, () => press("+ Add debt")],
  ["New recurring, Amount", (t) => { manage(/Recurring/); type("new-rec-name", "Rent"); const b = typeIn(el("new-rec-amount"), t); setDate("new-rec-start", "2026-12-01"); return b; }, () => press("+ Add recurring")],
  ["New recurring, Total", (t) => { manage(/Recurring/); type("new-rec-name", "Rent"); type("new-rec-amount", "500"); setDate("new-rec-start", "2026-12-01"); press(/By amount/); return typeIn(screen.getByPlaceholderText(/Total amount/), t); }, () => press("+ Add recurring")],
  ["Extra payment", (t) => { manage(/Recurring/, { recurring: [REC] }); press(/extra/); return typeIn(screen.getByPlaceholderText("Extra amount"), t); }, () => press("Log")],
  ["Transfer, Amount", (t) => { manage(/Transfer/); fireEvent.click(screen.getAllByRole("button", { name: /Other/ }).at(-1)!); return typeIn(el("new-transfer-amount"), t); }, () => press("⇄ Transfer")],
  ["Entry, Amount", (t) => { panel(); toggle("Wants"); return typeIn(el("tx-amount"), t); }, () => press("+ Add entry")],
  ["Entry, paid from the safety net", (t) => { panel(); toggle("Wants"); type("tx-amount", "80"); press(/Pay this from Safety net/); return typeIn(screen.getByPlaceholderText(/Full amount/), t); }, () => press("+ Add entry")],
  ["Entry, added to the safety net", (t) => { panel(); toggle("Savings"); type("tx-amount", "80"); press(/Also add to Safety net/); return typeIn(screen.getByPlaceholderText(/Full amount/), t); }, () => press("+ Add entry")],
  ["Split entry, dollars", (t) => { panel(); toggle("Wants"); press(/Split/i); const b = typeIn(el("tx-split-usd"), t); type("tx-split-lbp", "895000"); return b; }, () => press("+ Add entry")],
  ["Split entry, lira", (t) => { panel(); toggle("Wants"); press(/Split/i); type("tx-split-usd", "10"); return typeIn(el("tx-split-lbp"), t); }, () => press("+ Add entry")],
  ["Edit debt, Min/mo", (t) => { live(base({ debts: [DEBT] }), (d, c) => <EditDebtSheet debt={d.debts[0]} financials={d} onChange={c} onClose={close} />); return typeIn(el("edit-debt-min"), t); }, () => press("Save")],
  ["Edit goal, Target", (t) => { live(base({ goals: [GOAL] }), (d, c) => <EditGoalSheet goal={d.goals[0]} financials={d} onChange={c} onClose={close} />); return typeIn(el("edit-goal-target"), t); }, () => press("Save")],
  ["Edit goal, Saved", (t) => { live(base({ goals: [GOAL] }), (d, c) => <EditGoalSheet goal={d.goals[0]} financials={d} onChange={c} onClose={close} />); return typeIn(el("edit-goal-saved"), t); }, () => press("Save")],
  ["Edit asset, Value", (t) => { live(base({ assets: [{ id: "a1", name: "Car", value: 10000, currency: "USD", createdAt: "2026-09-15T09:00:00.000Z" } as StoredAsset] }), (d, c) => <EditAssetSheet asset={d.assets[0]} financials={d} onChange={c} onClose={close} />); return typeIn(el("edit-asset-value"), t); }, () => press("Save")], // TODO 145
  ["Edit recurring, Amount", (t) => { live(base({ recurring: [REC] }), (d, c) => <EditRecurringSheet recurring={d.recurring[0]} financials={d} onChange={c} onClose={close} />); return typeIn(el("edit-rec-amount"), t); }, () => press("Save")],
  ["Edit recurring, Total", (t) => { live(base({ recurring: [{ ...REC, totalAmount: 900 }] }), (d, c) => <EditRecurringSheet recurring={d.recurring[0]} financials={d} onChange={c} onClose={close} />); return typeIn(screen.getByPlaceholderText(/Total amount/), t); }, () => press("Save")],
  ["Edit entry, Amount", (t) => { live(base({ transactions: [ROW] }), (d, c) => <EditTransactionSheet transaction={d.transactions[0]} financials={d} onChange={c} onClose={close} />); return typeIn(el("edit-tx-amount"), t); }, () => press("Save")],
  ["Edit entry, safety net", (t) => { live(base({ transactions: [ROW] }), (d, c) => <EditTransactionSheet transaction={d.transactions[0]} financials={d} onChange={c} onClose={close} />); return typeIn(screen.getByText("Emergency fund").closest("div.rounded-lg")!.querySelector("input")!, t); }, () => press("Save")],
  ["Edit entry, debt correction", (t) => { live(base({ debts: [DEBT], transactions: [CORRECTION] }), (d, c) => <EditTransactionSheet transaction={d.transactions[0]} financials={d} onChange={c} onClose={close} />); return typeIn(screen.getByText("Debt correction", { selector: "p" }).closest("div.rounded-lg")!.querySelector("input")!, t); }, () => press("Save")],
  ["Edit entry, foreign cash", (t) => { live(base({ transactions: [EXCH] }), (d, c) => <EditTransactionSheet transaction={d.transactions[0]} financials={d} onChange={c} onClose={close} />); return typeIn(el("edit-tx-fx"), t); }, () => press("Save")],
  ["Pay debt, Amount", (t) => { live(base({ debts: [DEBT] }), (d, c) => <PayDebtSheet debt={d.debts[0]} financials={d} onChange={c} onClose={close} />); return typeIn(el("pay-debt-amount"), t); }, () => press("Save")],
  ["Pay debt, from the safety net", (t) => { live(base({ debts: [DEBT] }), (d, c) => <PayDebtSheet debt={d.debts[0]} financials={d} onChange={c} onClose={close} />); type("pay-debt-amount", "80"); press(/Pay this from Safety net/); return typeIn(screen.getByPlaceholderText(/Full amount/), t); }, () => press("Save")],
  ["Goals, custom amount, Pay", (t) => typeIn(goalBox(), t), () => press("Pay")],
  ["Goals, custom amount, Enter", (t) => typeIn(goalBox(), t), (b) => { fireEvent.keyDown(b, { key: "Enter" }); }],
  ["New tracked balance", (t) => { balances([]); type("new-tb-name", "Wallet"); return typeIn(el("new-tb-balance"), t); }, () => press("+ Track this balance")],
  ["Check-in, dollars", (t) => { balances([CASH]); return typeIn(screen.getByPlaceholderText("What you have now"), t); }, () => press("Update")],
  ["Check-in, lira", (t) => { balances([CASH]); typeIn(screen.getByPlaceholderText("What you have now"), "50"); return typeIn(screen.getByPlaceholderText("Lira you have now (L£)"), t); }, () => press("Update")],
  ["Wishlist, Price", (t) => { live(base(), (d, c) => <WishlistScreen financials={d} onChange={c} {...({} as { onNavigate: () => void })} />); type("wish-name", "Stool"); return typeIn(el("wish-price"), t); }, () => press("+ Add to wishlist")],
  ["New trip, Budget", (t) => { trips(); tripForm(); return typeIn(el("trip-budget"), t); }, () => press("Save trip")],
  ["New trip, a category's budget", (t) => { trips(); tripForm(); press("Add a category budget"); type("trip-cat-0", "dining"); return typeIn(el("trip-cat-amount-0"), t); }, () => press("Save trip")],
  ["Exchange, paid", (t) => { const f = fx("Record an exchange"); const b = typeIn(f.getByLabelText("Amount paid"), t); typeIn(f.getByLabelText("Amount received"), "460"); return b; }, () => fireEvent.click(screen.getByRole("button", { name: "Save exchange" }))],
  ["Exchange, received", (t) => { const f = fx("Record an exchange"); typeIn(f.getByLabelText("Amount paid"), "500"); return typeIn(f.getByLabelText("Amount received"), t); }, () => fireEvent.click(screen.getByRole("button", { name: "Save exchange" }))],
  ["Spend from foreign cash", (t) => { const f = fx("Spend from foreign cash"); const b = typeIn(f.getByLabelText("Amount"), t); typeIn(f.getByLabelText("Description"), "Tea"); return b; }, () => fireEvent.click(screen.getByRole("button", { name: "Save spend" }))],
  ["Change back, given", (t) => { const f = fx("Change back"); const b = typeIn(f.getByLabelText("Amount changed back"), t); typeIn(f.getByLabelText("Amount received"), "105"); return b; }, () => fireEvent.click(screen.getByRole("button", { name: "Save change-back" }))],
  ["Change back, received", (t) => { const f = fx("Change back"); typeIn(f.getByLabelText("Amount changed back"), "100"); return typeIn(f.getByLabelText("Amount received"), t); }, () => fireEvent.click(screen.getByRole("button", { name: "Save change-back" }))],
  ["Cash received", (t) => { const f = fx("Cash received"); const b = typeIn(f.getByLabelText("Amount"), t); typeIn(f.getByLabelText("Description"), "Ana"); return b; }, () => fireEvent.click(screen.getByRole("button", { name: "Save cash received" }))],
  ["Edit a foreign cash entry", (t) => {
    live(base({ transactions: [EXCH], foreignEntries: [DINNER] }), (d, c) => <ForeignCashPanel financials={d} onChange={c} />);
    const line = within(screen.getByRole("region", { name: "EUR cash" })).getAllByRole("listitem").find((li) => li.textContent!.includes("Dinner"))!;
    fireEvent.click(within(line).getByRole("button", { name: "Edit entry" }));
    return typeIn(within(screen.getByRole("form", { name: "Edit entry" })).getByLabelText("Amount"), t);
  }, () => fireEvent.click(screen.getByRole("button", { name: "Save changes" }))],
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

describe("typed past its limit, pressed without leaving the box: nothing saved; the line says the most it takes", () => {
  it.each(CASES)("%s", (_box, fill, submit) => {
    close.mockReset();
    const box = fill(OVER);
    expect(lineOf(box)).toMatch(/^The most this box takes is [\d,]+\.$/);
    submit(box);
    expect(writes).toEqual([]);
    expect(close).not.toHaveBeenCalled();
  });
});

describe("left: cut to the most, and said; pressed then, nothing past the most is written", () => {
  it.each(CASES)("%s", (_box, fill, submit) => {
    const box = fill(OVER);
    fireEvent.blur(box);
    expect(box.value).not.toMatch(/9{12}/);
    expect(lineOf(box)).toMatch(/^Cut to -?[\d,]+, the most this box takes\.$/);
    submit(box);
    expect(JSON.stringify(writes)).not.toMatch(PAST);
  });
});

describe("M9: the button is off while the box is past its limit, on once it's cut", () => {
  // Goals' pay() already refuses a figure past the limit (it cuts the field: GoalsScreen.money-field), so nothing saved
  // doesn't show that Pay is off; this does.
  it("Goals: Pay", () => {
    const box = goalBox();
    typeIn(box, OVER);
    const pay = () => (screen.getByRole("button", { name: "Pay" }) as HTMLButtonElement).disabled;
    expect(pay()).toBe(true);
    fireEvent.blur(box);
    expect(pay()).toBe(false);
  });
});

describe("Close this cycle: each box", () => {
  const onConfirm = vi.fn();
  const open = () => render(<ThemeProvider><CloseCycleModal cycleLabel="November 2026" rows={[{ tb: CASH, expectedAtClose: 120 }]} adjustmentRows={[{ key: "d1", name: "Car loan", currency: "USD", expected: 5000, hint: "Read it" }]} daysLate={0} rangeEnd="30/11/2026" lbpRateAtClose={89_500} reopenable onConfirm={onConfirm} onCancel={vi.fn()} /></ThemeProvider>);
  const go = () => fireEvent.click(screen.getAllByRole("button").find((b) => /^Close/.test(b.textContent ?? "") && !b.getAttribute("aria-label"))!);
  beforeEach(() => onConfirm.mockReset());
  it.each([
    ["what it holds", () => typeIn(el("close-amt-cash"), OVER)],
    ["the lira", () => { type("close-amt-cash", "120"); return typeIn(screen.getByPlaceholderText("Lira you have now (L£)"), OVER); }],
    ["a debt's figure", () => { type("close-amt-cash", "120"); return typeIn(el("close-adj-d1"), OVER); }],
  ] as [string, () => HTMLInputElement][])("%s: past the limit it can't be closed; left, it's cut and said", (_w, fill) => {
    open();
    const box = fill();
    expect(lineOf(box)).toMatch(/^The most this box takes is/);
    go(); expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.blur(box);
    expect(lineOf(box)).toMatch(/^Cut to /);
    go(); expect(JSON.stringify(onConfirm.mock.calls)).not.toMatch(PAST);
  });
});

describe("a statement's row", () => {
  it("past the limit Import is off; left, it's cut and said, and nothing past the most is imported", async () => {
    vi.mocked(parseNeoStatement).mockReturnValue({ transactions: [{ date: "2026-11-03", description: "Bistro", amount: 46.8 }, { date: "2026-11-05", description: "Market", amount: 120 }], openingBalance: null, closingBalance: null, closingBalanceDate: null, unmatchedRefunds: [], skippedTransferCount: 0, unparsedAmountCount: 0, noRowsFound: false } as ParseResult);
    const onImport = vi.fn<(p: Partial<LocalFinancials>) => void>();
    const { container } = render(<ThemeProvider><ImportStatement financials={base()} onImport={onImport} onClose={vi.fn()} /></ThemeProvider>);
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(["%PDF"], "s.pdf", { type: "application/pdf" })] } });
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    await screen.findByRole("button", { name: "Import 2 transactions" });
    const box = typeIn(screen.getAllByPlaceholderText("0.00")[0], OVER);
    expect(lineOf(box)).toMatch(/^The most this box takes is 100,000,000\.$/);
    fireEvent.click(screen.getByRole("button", { name: /^Import \d/ }));
    expect(onImport).not.toHaveBeenCalled();
    fireEvent.blur(box);
    expect(lineOf(box)).toBe("Cut to 100,000,000, the most this box takes.");
    fireEvent.click(screen.getByRole("button", { name: /^Import \d/ }));
    await vi.waitFor(() => expect(onImport).toHaveBeenCalled());
    expect(JSON.stringify(onImport.mock.calls)).not.toMatch(PAST);
  });
});
