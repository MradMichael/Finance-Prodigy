// TODO 151, PR 2 (owner-approved 2026-12-07; go 2026-12-09): Edit entry follows Edit asset's rule (TODO 145), field by field.
//   - An untouched field shows the entry as it is now, so a change another device made while the sheet is open shows in it.
//   - Save writes only the fields typed that differ from the entry as it is when Save is pressed. Nothing changed: nothing
//     written, no edit time.
//   - Linked parts are units (the safety-net portion, the debt link with its correction, the recurring link, "borrowed
//     for"): untouched, each is kept as the entry has it now; touched, it's saved as before. The amount and its currency
//     are one unit, as Edit recurring's (#54, choice 1), and so are the type and its direction, and the payment method with
//     its card and note.
//   - Q1 (owner): a field typed here and also changed on another device says so under it before Save, only while Save would
//     write over that change; each line ends "Saving keeps yours." (owner, 2026-12-09).
//   - Owner, 2026-12-09: a field counts as touched from the first key, a half-typed date included, so a change from another
//     device never replaces it.
import { describe, it, expect, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import EditTransactionSheet from "./EditTransactionSheet";
import { ThemeProvider } from "../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials, type StoredDebt, type StoredTransaction } from "../lib/localData";

afterEach(cleanup);

const ENTRY = { id: "e1", amount: 50, currency: "USD", bucket: "NEEDS", description: "Groceries", date: "2026-11-20", category: "groceries", paymentMethod: "cash", createdAt: "2026-11-20T09:00:00.000Z", updatedAt: "2026-11-20T09:00:00.000Z" } as StoredTransaction;
const debt = (id: string, name: string) => ({ id, name, balance: 900, openingBalance: 900, apr: 0, minPayment: 0, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z" }) as StoredDebt;
const VISA = debt("d1", "Visa"), CAR = debt("d2", "Car loan");
const base = (e: Partial<StoredTransaction> = {}, o: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 3000, debts: [VISA, CAR], transactions: [{ ...ENTRY, ...e }], ...o }) as LocalFinancials;

let writes: LocalFinancials[] = [];
let closes = 0;
let current: LocalFinancials = base();
let setData: (d: LocalFinancials) => void = () => {};
/** The sheet as the page opens it: the entry as it is now, re-rendered when the data changes (a merge); closed for real. */
function open(d: LocalFinancials = base()) {
  writes = []; closes = 0; current = d;
  function Live() {
    const [data, set] = useState(d);
    setData = (n) => { current = n; set(n); };
    const [shown, setShown] = useState(true);
    const tx = data.transactions.find((t) => t.id === "e1");
    return (
      <ThemeProvider>
        {shown && tx ? <EditTransactionSheet transaction={tx} financials={data} onChange={(n) => { writes.push(n); current = n; set(n); }} onClose={() => { closes++; setShown(false); }} /> : null}
      </ThemeProvider>
    );
  }
  render(<Live />);
}
/** Another device's change arriving while the sheet is open: the fetch's merge, re-rendering the page. */
const merge = (f: (d: LocalFinancials) => LocalFinancials) => act(() => setData(f(current)));
const STAMP = "2026-11-25T09:00:00.000Z";
const withEntry = (patch: Partial<StoredTransaction>) => (d: LocalFinancials) =>
  ({ ...d, transactions: d.transactions.map((t) => (t.id === "e1" ? { ...t, ...patch, updatedAt: STAMP } : t)) });

const box = (id: string) => document.getElementById(id) as HTMLInputElement;
const type = (id: string, v: string) => fireEvent.change(box(id), { target: { value: v } });
const typeDate = (id: string, iso: string) => fireEvent.change(box(id).parentElement!.querySelector('input[type="date"]')!, { target: { value: iso } });
const tap = (name: RegExp | string) => fireEvent.click(screen.getByRole("button", { name }));
const save = () => tap("Save");
const entryOf = (d: LocalFinancials) => d.transactions.find((t) => t.id === "e1")!;
const said = (el: Element) => (el.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean)
  .map((i) => document.getElementById(i)?.textContent ?? "").filter((t) => /another device/.test(t));
const lineUnder = (id: string) => said(box(id));
const lineAt = (id: string) => document.getElementById(id)?.textContent ?? "";
const anyLine = () => document.body.textContent?.match(/[^.]*another device[^.]*\./g) ?? [];
const saveButton = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
const finishUnder = (id: string) => (box(id).getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean)
  .map((i) => document.getElementById(i)?.textContent ?? "").filter((t) => /Finish the date/.test(t));
const changedTo = (shown: string) => `Changed on another device to ${shown} while you were editing. Saving keeps yours.`;
const CLEARED = "Cleared on another device while you were editing. Saving keeps yours.";

describe("an untouched field follows the entry as it is now", () => {
  it("the amount, description and date another device changed show in the boxes", () => {
    open();
    merge(withEntry({ amount: 1500, description: "Supermarket", date: "2026-11-22" }));
    expect(box("edit-tx-amount").value).toBe("1,500");
    expect(box("edit-tx-desc").value).toBe("Supermarket");
    expect(box("edit-tx-date").value).toBe("22");
  });

  it("the category, the type and the payment another device changed show", () => {
    open(base({}, { cards: [{ id: "c1", type: "Visa", last4: "1234", label: "Visa •••• 1234" }] }));
    merge(withEntry({ category: "dining", bucket: "WANTS", paymentMethod: "card", cardId: "c1", cardLabel: "Visa •••• 1234" }));
    expect((box("edit-tx-category") as unknown as HTMLSelectElement).value).toBe("dining");
    const border = (name: string) => screen.getByRole("button", { name }).style.border;
    expect(border("✨ Wants")).not.toBe(border("💰 Savings")); // Wants picked; Savings, as Needs now, not
    expect(border("🏠 Needs")).toBe(border("💰 Savings"));
    expect(screen.getByRole("button", { name: "💳 Card" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("the linked parts another device changed show: the safety-net portion, the correction, the recurring link", () => {
    open(base({ efAmount: 20, debtId: "d1", debtAdjustment: -100, recurringId: "r1", cycleDate: "2026-11-01" }));
    expect(screen.getByText(/Settles:/)).toBeTruthy();
    merge(withEntry({ efAmount: 30, debtAdjustment: -120, cycleDate: null }));
    expect(box("edit-tx-ef").value).toBe("30");
    expect(box("edit-tx-debt-adj").value).toBe("120");
    expect(screen.queryByText(/Settles:/)).toBeNull();
  });
});

describe("Save writes only the fields typed that differ", () => {
  it("nothing typed: nothing written, no edit time, and the sheet closes", () => {
    open();
    save();
    expect(writes).toHaveLength(0);
    expect(closes).toBe(1);
  });

  it("fields typed to the values they already have: nothing written", () => {
    open();
    type("edit-tx-amount", "50");
    type("edit-tx-desc", "Groceries ");
    tap("💵 Cash");
    save();
    expect(writes).toHaveLength(0);
    expect(closes).toBe(1);
  });

  it("the description typed while another device changed the amount: the description written, the other device's amount kept", () => {
    open();
    merge(withEntry({ amount: 1500 }));
    type("edit-tx-desc", "Food");
    save();
    expect(writes).toHaveLength(1);
    expect(entryOf(writes[0])).toMatchObject({ description: "Food", amount: 1500, date: "2026-11-20", category: "groceries" });
    expect(entryOf(writes[0]).updatedAt).not.toBe(STAMP);
  });

  it("the amount typed while another device changed the description and category: both kept", () => {
    open();
    merge(withEntry({ description: "Supermarket", category: "dining" }));
    type("edit-tx-amount", "60");
    save();
    expect(entryOf(writes[0])).toMatchObject({ amount: 60, description: "Supermarket", category: "dining" });
  });

  it("the date typed while another device changed the payment: the payment kept", () => {
    open();
    merge(withEntry({ paymentMethod: "other", paymentNote: "Sam paid" }));
    typeDate("edit-tx-date", "2026-11-21");
    save();
    expect(entryOf(writes[0])).toMatchObject({ date: "2026-11-21", paymentMethod: "other", paymentNote: "Sam paid" });
  });
});

describe("units: touched, saved as shown; untouched, kept as the entry has it now", () => {
  it("the amount and its currency: an amount typed while another device moved the entry to lira is saved in dollars", () => {
    open();
    type("edit-tx-amount", "60");
    merge(withEntry({ currency: "LBP" }));
    save();
    expect(entryOf(writes[0])).toMatchObject({ amount: 60, currency: "USD" });
  });

  it("the type: Wants typed while another device changed the amount: the amount kept", () => {
    open();
    merge(withEntry({ amount: 75 }));
    tap("✨ Wants");
    save();
    expect(entryOf(writes[0])).toMatchObject({ bucket: "WANTS", amount: 75 });
  });

  it("the direction: Pool lost this typed while another device changed the amount: the new amount, lost", () => {
    open(base({ bucket: "TRANSFER", amount: 900, description: "Moved" }));
    merge(withEntry({ amount: 1000 }));
    tap("📤 Pool lost this");
    save();
    expect(entryOf(writes[0])).toMatchObject({ bucket: "TRANSFER", amount: -1000 });
  });

  it("the payment: a note typed while another device changed the category: the category kept", () => {
    open();
    merge(withEntry({ category: "dining" }));
    tap("🔗 Other");
    fireEvent.change(screen.getByPlaceholderText("Who paid or how?"), { target: { value: "Sam paid" } });
    save();
    expect(entryOf(writes[0])).toMatchObject({ paymentMethod: "other", paymentNote: "Sam paid", category: "dining" });
  });

  it("the safety-net portion another device changed is kept when only the description is typed", () => {
    open(base({ efAmount: 20 }));
    merge(withEntry({ efAmount: 30 }));
    type("edit-tx-desc", "Food");
    save();
    expect(entryOf(writes[0]).efAmount).toBe(30);
  });

  it("a lira entry's safety-net portion, untouched, is kept exactly (no round trip through lira)", () => {
    open(base({ currency: "LBP", amount: 2_983_303.5, efAmount: 33.333 }, { lbpRateLog: [{ from: "2026-01-01", value: 89_500 }] } as Partial<LocalFinancials>));
    type("edit-tx-desc", "Food");
    save();
    expect(entryOf(writes[0]).efAmount).toBe(33.333);
  });

  it("a lira entry's date typed, its portion untouched: worked out again from the lira figure at the new day's rate, as before", () => {
    open(base({ currency: "LBP", amount: 8_950_000, efAmount: 100 }, { lbpRateLog: [{ from: "2026-01-01", value: 89_500 }, { from: "2026-11-24", value: 90_000 }] } as Partial<LocalFinancials>));
    typeDate("edit-tx-date", "2026-11-25");
    save();
    expect(entryOf(writes[0]).efAmount).toBe(99.44);
  });

  it("the debt link and its correction another device changed are kept", () => {
    open(base({ debtId: "d1", debtAdjustment: -100 }));
    merge(withEntry({ debtAdjustment: -120 }));
    type("edit-tx-desc", "Food");
    save();
    expect(entryOf(writes[0])).toMatchObject({ debtId: "d1", debtAdjustment: -120 });
  });

  it("the recurring link another device detached stays detached", () => {
    open(base({ recurringId: "r1", cycleDate: "2026-11-01" }));
    merge(withEntry({ cycleDate: null }));
    type("edit-tx-desc", "Food");
    save();
    expect(entryOf(writes[0]).cycleDate).toBeNull();
  });

  it("\"borrowed for\" another device changed is kept, and the list shows it", () => {
    open(base({ bucket: "TRANSFER", amount: 900, description: "Borrowed", borrowedForDebtId: "d1" }));
    merge(withEntry({ borrowedForDebtId: "d2" }));
    const list = screen.getByLabelText("Money borrowed for", { exact: true }) as HTMLSelectElement;
    expect(list.value).toBe("d2");
    type("edit-tx-desc", "Loan");
    save();
    expect(entryOf(writes[0]).borrowedForDebtId).toBe("d2");
  });

  it("the trip another device changed is kept", () => {
    const trips = [{ id: "tr1", name: "Paris" }, { id: "tr2", name: "Rome" }] as LocalFinancials["trips"];
    open(base({ tripId: "tr1" }, { trips }));
    merge(withEntry({ tripId: "tr2" }));
    type("edit-tx-desc", "Food");
    save();
    expect(entryOf(writes[0]).tripId).toBe("tr2");
  });
});

describe("Q1: a field typed here and also changed on another device says so under it", () => {
  it("money: the amount, wired to its box", () => {
    open();
    type("edit-tx-amount", "60");
    merge(withEntry({ amount: 1500 }));
    expect(lineUnder("edit-tx-amount")).toEqual([changedTo("$1,500.00")]);
  });

  it("money: the currency moved to lira, said in lira", () => {
    open();
    type("edit-tx-amount", "60");
    merge(withEntry({ currency: "LBP" }));
    expect(lineUnder("edit-tx-amount")).toEqual([changedTo("L£50")]);
  });

  it("text: the description, quoted", () => {
    open();
    type("edit-tx-desc", "Food");
    merge(withEntry({ description: "Supermarket" }));
    expect(lineUnder("edit-tx-desc")).toEqual([changedTo('"Supermarket"')]);
  });

  it("a date", () => {
    open();
    typeDate("edit-tx-date", "2026-11-21");
    merge(withEntry({ date: "2026-11-22" }));
    expect(lineUnder("edit-tx-date")).toEqual([changedTo("22/11/2026")]);
  });

  it("a choice: the category, and No category", () => {
    open();
    fireEvent.change(box("edit-tx-category"), { target: { value: "dining" } });
    merge(withEntry({ category: "transport" }));
    expect(lineUnder("edit-tx-category")).toEqual([changedTo('"Transport"')]);
    merge(withEntry({ category: undefined }));
    expect(lineUnder("edit-tx-category")).toEqual([changedTo('"No category"')]);
  });

  it("a choice: the type, by its label, on its buttons", () => {
    open();
    tap("✨ Wants");
    merge(withEntry({ bucket: "SAVINGS" }));
    expect(said(screen.getByRole("button", { name: "✨ Wants" }))).toEqual([changedTo('"Savings"')]);
  });

  it("a choice: the direction alone, by its label", () => {
    open();
    tap("🔁 Transfer"); // from spending, a transfer that lost (retagBucketAmount)
    merge(withEntry({ bucket: "TRANSFER", amount: 50 }));
    expect(said(screen.getByRole("button", { name: "📤 Pool lost this" }))).toEqual([changedTo('"Pool gained this"')]);
  });

  it("a choice: the payment, by what it shows (the card's name, the note, the method)", () => {
    open(base({}, { cards: [{ id: "c1", type: "Visa", last4: "1234", label: "Visa •••• 1234" }] }));
    tap("🔗 Other");
    fireEvent.change(screen.getByPlaceholderText("Who paid or how?"), { target: { value: "Sam paid" } });
    merge(withEntry({ paymentMethod: "card", cardId: "c1", cardLabel: "Visa •••• 1234" }));
    expect(said(screen.getByRole("button", { name: "💵 Cash" }))).toEqual([changedTo('"Visa •••• 1234"')]);
    merge(withEntry({ paymentMethod: "other", cardId: undefined, cardLabel: undefined, paymentNote: "Rami lent it" }));
    expect(said(screen.getByRole("button", { name: "💵 Cash" }))).toEqual([changedTo('"Rami lent it"')]);
    merge(withEntry({ paymentMethod: "cash", paymentNote: undefined })); // back to what it was when typing began: no line
    expect(anyLine()).toEqual([]);
    cleanup();
    open(base({ paymentMethod: "card", cardId: "c1", cardLabel: "Visa •••• 1234" }, { cards: [{ id: "c1", type: "Visa", last4: "1234", label: "Visa •••• 1234" }] }));
    tap("🔗 Other");
    merge(withEntry({ paymentMethod: "cash", cardId: undefined, cardLabel: undefined }));
    expect(said(screen.getByRole("button", { name: "💵 Cash" }))).toEqual([changedTo('"Cash"')]);
  });

  it("a choice: the trip", () => {
    const trips = [{ id: "tr1", name: "Paris" }, { id: "tr2", name: "Rome" }] as LocalFinancials["trips"];
    open(base({}, { trips }));
    fireEvent.change(box("edit-tx-trip"), { target: { value: "tr1" } });
    merge(withEntry({ tripId: "tr2" }));
    expect(lineUnder("edit-tx-trip")).toEqual([changedTo('"Rome"')]);
  });

  it("the foreign amount, in its own currency", () => {
    open(base({ fx: { code: "EUR", amount: 40, kind: "exchange" } }));
    type("edit-tx-fx", "45");
    merge(withEntry({ fx: { code: "EUR", amount: 50, kind: "exchange" } }));
    expect(lineUnder("edit-tx-fx")).toEqual([changedTo("€50.00")]);
  });

  it("the safety-net portion: changed, and detached", () => {
    open(base({ efAmount: 20 }));
    type("edit-tx-ef", "25");
    merge(withEntry({ efAmount: 30 }));
    expect(lineUnder("edit-tx-ef")).toEqual([changedTo("$30.00")]);
    merge(withEntry({ efAmount: null }));
    expect(lineAt("edit-tx-ef-elsewhere")).toBe(CLEARED);
  });

  it("the debt correction, as the box reads it, and the debt itself", () => {
    open(base({ debtId: "d1", debtAdjustment: -100 }));
    type("edit-tx-debt-adj", "150");
    merge(withEntry({ debtAdjustment: -120 }));
    expect(lineUnder("edit-tx-debt-adj")).toEqual([changedTo("$120.00")]);
    merge(withEntry({ debtId: "d2" }));
    expect(lineUnder("edit-tx-debt")).toEqual([changedTo('"Car loan"')]);
  });

  it("the recurring link: detached here, moved on another device", () => {
    open(base({ recurringId: "r1", cycleDate: "2026-11-01" }));
    tap("Detach this transaction from its recurring cycle");
    merge(withEntry({ cycleDate: "2026-12-01" }));
    expect(lineAt("edit-tx-cycle-elsewhere")).toBe(changedTo("01/12/2026"));
  });

  it("the recurring link's line is on the page, empty, before anything changes, and the same region takes the text (owner, 2026-12-09)", () => {
    open(base({ recurringId: "r1", cycleDate: "2026-11-01" }));
    const region = document.getElementById("edit-tx-cycle-elsewhere")!;
    expect(region.getAttribute("aria-live")).toBe("polite");
    expect(region.textContent).toBe("");
    tap("Detach this transaction from its recurring cycle");
    expect(region.isConnected).toBe(true);
    merge(withEntry({ cycleDate: "2026-12-01" }));
    expect(region.isConnected).toBe(true);
    expect(region.textContent).toBe(changedTo("01/12/2026"));
  });

  it("\"borrowed for\": a debt picked here, Not a loan on another device", () => {
    open(base({ bucket: "TRANSFER", amount: 900, description: "Borrowed", borrowedForDebtId: "d1" }));
    fireEvent.change(screen.getByLabelText("Money borrowed for", { exact: true }), { target: { value: "d2" } });
    merge(withEntry({ borrowedForDebtId: undefined }));
    expect(lineUnder("edit-tx-borrowed-for")).toEqual([changedTo('"Not a loan"')]);
  });

  it("no line for a field not typed, though it changed; none when changed to what was typed", () => {
    open();
    type("edit-tx-desc", "Food");
    merge(withEntry({ description: "Food", amount: 1500, category: "dining" }));
    expect(anyLine()).toEqual([]);
  });

  it("the line goes once the field is typed back to the other device's value", () => {
    open();
    type("edit-tx-desc", "Food");
    merge(withEntry({ description: "Supermarket" }));
    expect(lineUnder("edit-tx-desc")).toHaveLength(1);
    type("edit-tx-desc", "Supermarket");
    expect(anyLine()).toEqual([]);
  });
});

describe("a field counts as touched from the first key (owner, 2026-12-09)", () => {
  // Owner, 2026-12-09 (before #55's merge): while a date is half-typed, Save is off, with "Finish the date to save." under it.
  it("a half-typed date isn't replaced by another device's date; Save is off until it's whole, then saves it", () => {
    open();
    type("edit-tx-date", "1");
    expect(saveButton().disabled).toBe(true);
    expect(finishUnder("edit-tx-date")).toEqual(["Finish the date to save."]);
    merge(withEntry({ date: "2026-11-25", description: "Supermarket" }));
    expect(box("edit-tx-date").value).toBe("1");
    expect(lineUnder("edit-tx-date")).toEqual([changedTo("25/11/2026")]);
    save();
    expect(writes).toHaveLength(0);
    type("edit-tx-date", "18");
    expect(saveButton().disabled).toBe(false);
    expect(finishUnder("edit-tx-date")).toEqual([]);
    save();
    expect(entryOf(writes[0])).toMatchObject({ date: "2026-11-18", description: "Supermarket" });
  });

  it("a key in the date after a whole date was typed keeps the date typed, not the other device's (written after the code)", () => {
    open();
    typeDate("edit-tx-date", "2026-11-21");
    merge(withEntry({ date: "2026-11-25" }));
    type("edit-tx-date", "2");
    expect(lineUnder("edit-tx-date")).toEqual([changedTo("25/11/2026")]); // the date typed, 21/11, would still write over it
  });

  it("the date picked from the calendar while half-typed fills the boxes, and Save is on again", () => {
    open();
    type("edit-tx-date", "1");
    expect(saveButton().disabled).toBe(true);
    typeDate("edit-tx-date", "2026-11-20"); // the same date the field holds
    expect(box("edit-tx-date").value).toBe("20");
    expect(saveButton().disabled).toBe(false);
  });

  it("the first key in the amount box: another device's amount doesn't replace it", () => {
    open();
    type("edit-tx-amount", "6");
    merge(withEntry({ amount: 1500 }));
    expect(box("edit-tx-amount").value).toBe("6");
  });
});
