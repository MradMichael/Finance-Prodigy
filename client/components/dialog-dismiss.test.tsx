// TODO 146 (AUDIT 2.4.194, 2.4.196; owner-approved 2026-11-30: O1 (a), O2 (a), O3 (a), O4 (a)). A tap outside a dialog used
// to drop what was typed, and Android's Back left the page with the dialog open. Now, in the six dialogs that close by a tap
// outside and hold input: while nothing in them has changed, a tap outside or Back closes them; once anything has, neither
// does anything. The X, Cancel, Save and Escape are as before. The recovery code, shown once, ignores Back until Continue.
//
// Back reaches the page through the browser's CloseWatcher, which jsdom hasn't got. The stand-in does what the standard and
// Chromium's source say (and Edge was measured to do): a Back goes to the last watcher open, which is destroyed and then
// told; `cancel` isn't used, since it can't be stopped twice without a touch between. With no watcher, Back leaves the page.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useState, type ReactElement } from "react";
import { render, screen, fireEvent, cleanup, act, waitFor } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import EditDebtSheet from "./EditDebtSheet";
import EditGoalSheet from "./EditGoalSheet";
import EditAssetSheet from "./EditAssetSheet";
import EditRecurringSheet from "./EditRecurringSheet";
import PayDebtSheet from "./PayDebtSheet";
import EditTransactionSheet from "./EditTransactionSheet";
import ImportStatement from "./ImportStatement";
import RecoveryCodeModal from "./RecoveryCodeModal";
import CloseCycleModal from "./CloseCycleModal";
import RecurringModelNoticeModal from "./RecurringModelNoticeModal";
import { ThemeProvider } from "../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials, type StoredCard, type StoredDebt, type StoredGoal, type StoredRecurring, type StoredTransaction, type StoredAsset } from "../lib/localData";
import { extractPositionedText } from "../lib/statementImport/pdfText";
import { parseNeoStatement, type ParseResult } from "../lib/statementImport/neoBankAudiParser";

vi.mock("../lib/statementImport/pdfText", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/statementImport/pdfText")>()),
  extractPositionedText: vi.fn(async () => []),
}));
vi.mock("../lib/statementImport/neoBankAudiParser", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/statementImport/neoBankAudiParser")>()),
  parseNeoStatement: vi.fn(),
  guessAccountLast4: vi.fn(() => "4242"),
}));

// ── Back ──────────────────────────────────────────────────────────────────────
let watching: FakeCloseWatcher[] = [];
class FakeCloseWatcher {
  onclose: (() => void) | null = null;
  constructor() { watching.push(this); }
  destroy() { watching = watching.filter((w) => w !== this); }
}
/** One Back. False when nothing was watching: the browser would leave the page. */
function back(): boolean {
  const w = watching[watching.length - 1];
  if (!w) return false;
  act(() => { w.destroy(); w.onclose?.(); });
  return true;
}
const g = globalThis as unknown as { CloseWatcher?: unknown };
beforeEach(() => { watching = []; g.CloseWatcher = FakeCloseWatcher; });
afterEach(() => { cleanup(); delete g.CloseWatcher; vi.mocked(parseNeoStatement).mockReset(); vi.mocked(extractPositionedText).mockClear(); });

// ── The dialogs ───────────────────────────────────────────────────────────────
const CARD: StoredCard = { id: "c1", type: "Visa", last4: "1111", label: "Visa •••• 1111" };
const DEBT = { id: "d1", name: "Car loan", openingBalance: 5000, balance: 5000, apr: 9, minPayment: 150, currency: "USD", openedDate: "2026-01-01", createdAt: "2026-01-01T00:00:00.000Z" } as StoredDebt;
const GOAL = { id: "g1", name: "Laptop", emoji: "💻", targetAmount: 1200, currentAmount: 0, openingAmount: 0, currency: "USD", targetDate: "2027-03-01", createdAt: "2026-05-01T09:00:00.000Z" } as StoredGoal;
const REC = { id: "r1", name: "Uni", emoji: "U", amount: 750, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: "2026-06-01", createdAt: "2026-06-01T00:00:00.000Z" } as StoredRecurring;
const TX = { id: "t1", amount: 46.8, currency: "USD", bucket: "WANTS", description: "Bistro", date: "2026-10-03", efAmount: 5, cycleDate: "2026-10-01", recurringId: "r1", debtId: "d1" } as StoredTransaction;
const ASSET = { id: "a1", name: "Car", value: 10000, currency: "USD", createdAt: "2026-09-15T09:00:00.000Z" } as StoredAsset;
const data = { ...DEFAULT_DATA, income: 3000, debts: [DEBT], goals: [GOAL], recurring: [REC], transactions: [TX], cards: [CARD], emergencyFundOpeningBalance: 500, assets: [ASSET] } as LocalFinancials;

type Sheet = { financials: LocalFinancials; onChange: (d: LocalFinancials) => void; onClose: () => void };
interface Case { name: string; el: (p: Sheet) => ReactElement; text: string | null; date?: string; select?: string; press?: (string | RegExp)[] }
const CASES: Case[] = [
  { name: "Edit debt", el: (p) => <EditDebtSheet debt={DEBT} {...p} />, text: "edit-debt-name", date: "edit-debt-opened" },
  { name: "Edit goal", el: (p) => <EditGoalSheet goal={GOAL} {...p} />, text: "edit-goal-name", date: "edit-goal-date" },
  { name: "Edit recurring", el: (p) => <EditRecurringSheet recurring={REC} {...p} />, text: "edit-rec-name", date: "edit-rec-start", select: "edit-rec-freq", press: ["Wants", "L£ LBP", "📅 Date"] },
  { name: "Record a payment", el: (p) => <PayDebtSheet debt={DEBT} {...p} />, text: "pay-debt-amount", date: "pay-debt-date", select: "pay-debt-category", press: ["✨ Wants", /Pay this from Safety net/] },
  { name: "Edit entry", el: (p) => <EditTransactionSheet transaction={TX} {...p} />, text: "edit-tx-desc", date: "edit-tx-date", select: "edit-tx-debt", press: ["🏠 Needs", "Detach this transaction from its recurring cycle", "Detach this transaction from the emergency fund", "+ Add debt correction", "L£ LBP"] },
  { name: "Import statement", el: (p) => <ImportStatement financials={p.financials} onImport={(patch) => p.onChange({ ...p.financials, ...patch })} onClose={p.onClose} />, text: null },
  { name: "Edit asset", el: (p) => <EditAssetSheet asset={ASSET} {...p} />, text: "edit-asset-name" }, // TODO 145 (last: tests below pick CASES[0], [3], [4], [5] by place)
];
const WITH_FIELDS = CASES.filter((c) => c.text);

/** The dialog as the page opens it: it closes for real, and can be opened again. */
function open(el: (p: Sheet) => ReactElement) {
  function Harness() {
    const [shown, setShown] = useState(true);
    const [d, setD] = useState(data);
    return <ThemeProvider><button onClick={() => setShown(true)}>open again</button>{shown && el({ financials: d, onChange: setD, onClose: () => setShown(false) })}</ThemeProvider>;
  }
  render(<Harness />);
}
const dialog = () => screen.queryAllByRole("dialog")[0] ?? null;
const isOpen = () => dialog() !== null;
const overlay = () => dialog()!.closest(".fixed") as HTMLElement;
const tapOutside = () => fireEvent.click(overlay());
const field = (id: string) => document.getElementById(id) as HTMLInputElement;
const type = (id: string, v: string) => fireEvent.change(field(id), { target: { value: v } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const typed = (c: Case) => (c.text === "pay-debt-amount" ? "17" : "Typed by hand");
const CLOSING: [string, () => void][] = [["a tap outside", tapOutside], ["Back", () => { expect(back()).toBe(true); }]];
/** Neither a tap outside nor Back closes it, three times over, and Back never leaves the page. */
function expectStays() {
  for (let i = 0; i < 3; i++) {
    tapOutside();
    expect(isOpen(), "after a tap outside").toBe(true);
    expect(back(), "Back reaches the dialog, not the page before").toBe(true);
    expect(isOpen(), "after Back").toBe(true);
  }
}

describe("nothing changed: a tap outside or Back closes it", () => {
  for (const c of CASES) for (const [how, close] of CLOSING) {
    it(`${c.name}: ${how}`, () => {
      open(c.el);
      expect(isOpen()).toBe(true);
      close();
      expect(isOpen()).toBe(false);
    });
  }

  it.each(CASES.map((c) => [c.name, c] as const))("%s: a tap inside doesn't", (_, c) => {
    open(c.el);
    fireEvent.click(dialog()!);
    fireEvent.click(dialog()!.querySelector("p")!);
    expect(isOpen()).toBe(true);
    tapOutside(); // and it isn't a change
    expect(isOpen()).toBe(false);
  });

  it.each(WITH_FIELDS.map((c) => [c.name, c] as const))("%s: a field entered and left is no change", (_, c) => {
    open(c.el);
    fireEvent.focus(field(c.text!));
    fireEvent.blur(field(c.text!));
    expect(back()).toBe(true);
    expect(isOpen()).toBe(false);
  });
});

describe("anything changed: neither does anything", () => {
  it.each(WITH_FIELDS.map((c) => [c.name, c] as const))("%s: typed, and what was typed stays", (_, c) => {
    open(c.el);
    type(c.text!, typed(c));
    expectStays();
    expect(field(c.text!).value).toBe(typed(c));
  });

  it.each(WITH_FIELDS.map((c) => [c.name, c] as const))("%s: typed and typed back, still (O1 (a))", (_, c) => {
    open(c.el);
    const was = field(c.text!).value;
    type(c.text!, typed(c));
    type(c.text!, was);
    expectStays();
  });

  it.each(WITH_FIELDS.filter((c) => c.date).map((c) => [c.name, c] as const))("%s: one digit in a date box, not yet a date", (_, c) => {
    open(c.el);
    type(c.date!, "2");
    expectStays();
    expect(field(c.date!).value).toBe("2");
  });

  it.each(WITH_FIELDS.filter((c) => c.date).map((c) => [c.name, c] as const))("%s: a date pasted whole (its handler sets the boxes itself, with no change event)", (_, c) => {
    open(c.el);
    fireEvent.paste(field(c.date!), { clipboardData: { getData: () => "15/02/2026" } });
    expect(field(c.date!).value).toBe("15");
    expectStays();
  });

  it.each(WITH_FIELDS.filter((c) => c.date).map((c) => [c.name, c] as const))("%s: a date from the browser's own picker", (_, c) => {
    open(c.el);
    fireEvent.change(field(c.date!).closest(".dmy-field")!.querySelector('input[type="date"]')!, { target: { value: "2026-02-15" } });
    expectStays();
  });

  it.each(CASES.filter((c) => c.select).map((c) => [c.name, c] as const))("%s: a pick from a list", (_, c) => {
    open(c.el);
    const select = document.getElementById(c.select!) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: Array.from(select.options).map((o) => o.value).find((v) => v !== select.value) } });
    expectStays();
  });

  for (const c of CASES) for (const name of c.press ?? []) {
    it(`${c.name}: a button pressed (${name})`, () => {
      open(c.el);
      press(name);
      expectStays();
    });
  }

  it("Edit entry: a button's own inner text tapped counts as the button", () => {
    open(CASES[4].el);
    const b = screen.getByRole("button", { name: "Detach this transaction from its recurring cycle" });
    const inner = document.createElement("span");
    b.appendChild(inner);
    fireEvent.click(inner);
    expectStays();
  });

  it("Record a payment: a payment method pressed", () => {
    open(CASES[3].el);
    press(/Card/);
    expectStays();
  });

  it.each(WITH_FIELDS.map((c) => [c.name, c] as const))("%s: the X, Cancel and Escape still close it, and nothing is left watching", (_, c) => {
    for (const close of [() => press("Close"), () => press("Cancel"), () => fireEvent.keyDown(document, { key: "Escape" })]) {
      open(c.el);
      type(c.text!, typed(c));
      expectStays();
      close();
      expect(isOpen()).toBe(false);
      expect(watching).toHaveLength(0);
      expect(back()).toBe(false); // Back is the browser's again
      cleanup();
    }
  });

  it.each(WITH_FIELDS.map((c) => [c.name, c] as const))("%s: opened again, it starts unchanged", (_, c) => {
    open(c.el);
    type(c.text!, typed(c));
    expectStays();
    press("Cancel");
    press("open again");
    expect(isOpen()).toBe(true);
    expect(back()).toBe(true);
    expect(isOpen()).toBe(false);
  });

  it("Save closes it, and nothing is left watching", () => {
    open(CASES[0].el);
    type("edit-debt-name", "Renamed");
    press("Save");
    expect(isOpen()).toBe(false);
    expect(watching).toHaveLength(0);
  });
});

describe("Import statement, once a file is chosen", () => {
  const ROWS = [{ date: "2026-09-12", description: "SPINNEYS", amount: 42.5 }];
  const RESULT: ParseResult = { transactions: ROWS, openingBalance: null, closingBalance: null, closingBalanceDate: null, unmatchedRefunds: [], skippedTransferCount: 0, unparsedAmountCount: 0, noRowsFound: false };
  const choose = () => fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["%PDF"], "s.pdf", { type: "application/pdf" })] } });

  it("while it's read, at the card and at the review, neither does anything", async () => {
    let read: (v: never[]) => void = () => {};
    vi.mocked(extractPositionedText).mockImplementationOnce(() => new Promise((r) => { read = r as typeof read; }));
    vi.mocked(parseNeoStatement).mockReturnValue(RESULT);
    open(CASES[5].el);
    choose();
    expectStays();
    await waitFor(() => expect(extractPositionedText).toHaveBeenCalled());
    await act(async () => { read([]); });
    const cont = await screen.findByRole("button", { name: "Continue" });
    expectStays();
    fireEvent.click(cont);
    await screen.findByText(/selected\./);
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    expectStays();
    expect(screen.getByDisplayValue("SPINNEYS")).toBeTruthy();
  });

  // A tap outside takes the focus out of the dialog (a browser does; here it's taken), and it's still open now: Escape has
  // to work from there too. Import listened for it inside itself only (found live).
  it("the X and Escape still close it, also once a tap outside has taken the focus, and nothing is left watching", async () => {
    const outOfFocus = () => { tapOutside(); (document.activeElement as HTMLElement).blur(); expect(document.activeElement).toBe(document.body); };
    for (const close of [() => press("Close import dialog"), () => fireEvent.keyDown(dialog()!, { key: "Escape" }), () => { outOfFocus(); fireEvent.keyDown(document.body, { key: "Escape" }); }]) {
      vi.mocked(parseNeoStatement).mockReturnValue(RESULT);
      open(CASES[5].el);
      choose();
      await screen.findByRole("button", { name: "Continue" });
      close();
      expect(isOpen()).toBe(false);
      expect(watching).toHaveLength(0);
      cleanup();
    }
  });
});

describe("with another dialog on top", () => {
  const lira = { ...TX, currency: "LBP", amount: 300, efAmount: undefined, debtId: undefined, cycleDate: undefined } as StoredTransaction;
  it("the lira check over Edit entry: Back does nothing; a tap outside the check answers it, and the sheet stays", () => {
    open((p) => <EditTransactionSheet transaction={lira} {...p} />);
    press("Save");
    const check = () => screen.queryByRole("dialog", { name: "Confirm low LBP amount" });
    expect(check()).not.toBeNull();
    for (let i = 0; i < 3; i++) expect(back()).toBe(true);
    expect(check()).not.toBeNull();
    fireEvent.click(check()!.closest(".fixed")!);
    expect(check()).toBeNull();
    expect(isOpen()).toBe(true);
    expectStays();
  });

  it("Back doesn't close an unchanged sheet that is underneath another dialog, and doesn't leave the page", () => {
    function Two({ financials, onChange, onClose }: Sheet) {
      const [over, setOver] = useState(false);
      return <><EditDebtSheet debt={DEBT} financials={financials} onChange={onChange} onClose={onClose} /><button onClick={() => setOver(true)}>another</button>{over && <RecurringModelNoticeModal outstandingCount={2} onDismiss={() => setOver(false)} />}</>;
    }
    open((p) => <Two {...p} />);
    fireEvent.click(screen.getByText("another"));
    expect(back()).toBe(true);
    expect(screen.getAllByRole("dialog", { hidden: true })).toHaveLength(2);
  });
});

describe("the recovery code, shown once", () => {
  it("Back does nothing, before and after the box is ticked, however often; Continue goes on, and nothing is left watching", () => {
    const onContinue = vi.fn();
    function Page() {
      const [shown, setShown] = useState(true);
      return <ThemeProvider>{shown && <RecoveryCodeModal code="ABCD-EFGH-IJKL" onContinue={() => { onContinue(); setShown(false); }} />}</ThemeProvider>;
    }
    render(<Page />);
    for (let i = 0; i < 4; i++) expect(back()).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    for (let i = 0; i < 4; i++) expect(back()).toBe(true);
    expect(isOpen()).toBe(true);
    expect(screen.getByText("ABCD-EFGH-IJKL")).toBeTruthy();
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
    expect(onContinue).not.toHaveBeenCalled();
    fireEvent.click(overlay());
    expect(isOpen()).toBe(true);
    press("Continue");
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(watching).toHaveLength(0);
    expect(back()).toBe(false);
  });
});

describe("where nothing changes", () => {
  it("the other dialogs keep today's Back (O4 (a))", () => {
    render(<ThemeProvider><RecurringModelNoticeModal outstandingCount={2} onDismiss={vi.fn()} /></ThemeProvider>);
    expect(back()).toBe(false);
    cleanup();
    render(<ThemeProvider><CloseCycleModal cycleLabel="September 2026" rows={[]} adjustmentRows={[]} daysLate={0} rangeEnd="30/09/2026" reopenable lbpRateAtClose={89500} onCancel={vi.fn()} onConfirm={vi.fn()} /></ThemeProvider>);
    expect(back()).toBe(false);
  });

  it.each(CASES.map((c) => [c.name, c] as const))("%s: in a browser without CloseWatcher it opens, and a tap outside works the same", (_, c) => {
    delete g.CloseWatcher;
    open(c.el);
    if (c.text) { type(c.text, typed(c)); tapOutside(); expect(isOpen()).toBe(true); press("Cancel"); press("open again"); }
    tapOutside();
    expect(isOpen()).toBe(false);
  });

  it("no history entry is added, and a dialog watches once", () => {
    const before = history.length;
    open(CASES[0].el);
    expect(history.length).toBe(before);
    expect(watching).toHaveLength(1);
    const first = watching[0];
    type("edit-debt-name", "x");
    type("edit-debt-name", "xy");
    expect(watching).toEqual([first]);
    expect(watching[0]).toBe(first);
  });

  it("Back runs the close the dialog has now, not the one it opened with", () => {
    const old = vi.fn(), now = vi.fn();
    const at = (onClose: () => void) => <ThemeProvider><EditDebtSheet debt={DEBT} financials={data} onChange={vi.fn()} onClose={onClose} /></ThemeProvider>;
    const view = render(at(old));
    view.rerender(at(now));
    back();
    expect(old).not.toHaveBeenCalled();
    expect(now).toHaveBeenCalledTimes(1);
  });
});

// Read from source: a new dialog whose overlay closes it on any tap brings the bug back.
it("no dialog's overlay closes it on a tap unconditionally", () => {
  const dir = path.join(__dirname);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".tsx") && !f.includes(".test."));
  const bad = files.filter((f) => /className="fixed inset-0 z-50[^>]*onClick=\{onClose\}/.test(fs.readFileSync(path.join(dir, f), "utf8")));
  expect(bad).toEqual([]);
});
