// TODO 151 (owner-approved 2026-12-07): Edit recurring follows Edit asset's rule (TODO 145), field by field. Every field was
// captured at opening and written back by every Save, with an edit time.
//   - An untouched field shows the payment as it is now; Save writes only the fields typed that differ from the payment at
//     Save; nothing changed writes nothing and stamps nothing.
//   - The amount and its currency are one unit (an amount means nothing without its currency), and so is how it ends
//     (never, a date, or a total): touched, the unit is saved as shown; untouched, it's kept as the payment has it now.
//   - Q1 (owner): a field typed here and also changed on another device says so under it, before Save.
// Money in the payment's own currency.
import { describe, it, expect, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import EditRecurringSheet from "./EditRecurringSheet";
import { ThemeProvider } from "../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials, type StoredRecurring } from "../lib/localData";

afterEach(cleanup);

const RENT = {
  id: "r1", name: "Rent", emoji: "🏠", amount: 500, currency: "USD", frequency: "monthly", bucket: "NEEDS", category: "rent",
  startDate: "2026-01-01", endDate: null, totalAmount: null, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-11-01T09:00:00.000Z",
} as StoredRecurring;
const base = (r: StoredRecurring = RENT) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, recurring: [r], transactions: [] }) as LocalFinancials;

let writes: LocalFinancials[] = [];
let closes = 0;
let current: LocalFinancials = base();
let setData: (d: LocalFinancials) => void = () => {};
function open(d: LocalFinancials = base()) {
  writes = []; closes = 0; current = d;
  function Live() {
    const [data, set] = useState(d);
    setData = (n) => { current = n; set(n); };
    const [shown, setShown] = useState(true);
    const rec = (data.recurring ?? []).find((x) => x.id === "r1");
    return (
      <ThemeProvider>
        {shown && rec ? <EditRecurringSheet recurring={rec} financials={data} onChange={(n) => { writes.push(n); current = n; set(n); }} onClose={() => { closes++; setShown(false); }} /> : null}
      </ThemeProvider>
    );
  }
  render(<Live />);
}
const merge = (f: (d: LocalFinancials) => LocalFinancials) => act(() => setData(f(current)));
const withRec = (patch: Partial<StoredRecurring>) => (d: LocalFinancials) => ({ ...d, recurring: (d.recurring ?? []).map((x) => ({ ...x, ...patch, updatedAt: "2026-11-05T09:00:00.000Z" })) });

const box = (id: string) => document.getElementById(id) as HTMLInputElement;
const type = (id: string, v: string) => fireEvent.change(box(id), { target: { value: v } });
const typeDate = (id: string, iso: string) => fireEvent.change(box(id).parentElement!.querySelector('input[type="date"]')!, { target: { value: iso } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const save = () => press("Save");
const recOf = (d: LocalFinancials) => d.recurring![0];
const describedLines = (el: Element) => (el.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean)
  .map((i) => document.getElementById(i)?.textContent ?? "").filter((t) => /another device/.test(t));
const lineUnder = (id: string) => describedLines(box(id));
const anyLine = () => document.body.textContent?.match(/[^.]*another device[^.]*\./g) ?? [];

describe("an untouched field follows the payment as it is now", () => {
  it("an amount, a frequency and an end date another device changed show", () => {
    open();
    merge(withRec({ amount: 550, frequency: "quarterly", endDate: "2027-06-01" }));
    expect(box("edit-rec-amount").value).toBe("550");
    expect((box("edit-rec-freq") as unknown as HTMLSelectElement).value).toBe("quarterly");
    expect(box("edit-rec-end").value).toBe("01");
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
    type("edit-rec-name", "Rent");
    type("edit-rec-amount", "500");
    fireEvent.change(box("edit-rec-freq"), { target: { value: "monthly" } });
    press("Needs");
    press("$ USD");
    press("∞ Never");
    save();
    expect(writes).toHaveLength(0);
  });

  it("the amount typed while another device set an end date: the amount written, the other device's end date kept", () => {
    open();
    merge(withRec({ endDate: "2027-06-01" }));
    type("edit-rec-amount", "600");
    save();
    expect(writes).toHaveLength(1);
    expect(recOf(writes[0])).toMatchObject({ amount: 600, currency: "USD", endDate: "2027-06-01", frequency: "monthly", name: "Rent" });
    expect(recOf(writes[0]).updatedAt).not.toBe("2026-11-05T09:00:00.000Z");
  });

  it("the frequency changed while another device changed the amount: the other device's amount kept", () => {
    open();
    merge(withRec({ amount: 550 }));
    fireEvent.change(box("edit-rec-freq"), { target: { value: "quarterly" } });
    save();
    expect(recOf(writes[0])).toMatchObject({ amount: 550, frequency: "quarterly" });
  });

  it("the type changed while another device changed the category: the other device's category kept", () => {
    open();
    merge(withRec({ category: "utilities" }));
    press("Wants");
    save();
    expect(recOf(writes[0])).toMatchObject({ bucket: "WANTS", category: "utilities" });
  });

  it("the amount typed while another device moved it to lira: saved in the currency shown when it was typed", () => {
    open();
    type("edit-rec-amount", "600");
    merge(withRec({ amount: 45_000_000, currency: "LBP" }));
    save();
    expect(recOf(writes[0])).toMatchObject({ amount: 600, currency: "USD" });
  });

  it("an end date typed while another device changed the name: the other device's name kept", () => {
    open();
    merge(withRec({ name: "Flat rent" }));
    press("📅 Date");
    typeDate("edit-rec-end", "2027-12-01");
    save();
    expect(recOf(writes[0])).toMatchObject({ name: "Flat rent", endDate: "2027-12-01", totalAmount: null });
  });
});

describe("a field typed here and also changed on another device says so under it, before Save", () => {
  it("money: the amount", () => {
    open();
    type("edit-rec-amount", "600");
    expect(anyLine()).toEqual([]);
    merge(withRec({ amount: 550 }));
    expect(lineUnder("edit-rec-amount")).toEqual(["Amount: changed on another device to $550.00 while you were editing. Saving keeps yours."]);
  });

  it("money: the amount, moved to lira", () => {
    open();
    type("edit-rec-amount", "600");
    merge(withRec({ amount: 45_000_000, currency: "LBP" }));
    expect(lineUnder("edit-rec-amount")).toEqual(["Amount: changed on another device to L£45,000,000 while you were editing. Saving keeps yours."]);
  });

  it("text: the name, quoted", () => {
    open();
    type("edit-rec-name", "Flat");
    merge(withRec({ name: "Flat rent" }));
    expect(lineUnder("edit-rec-name")).toEqual(['Name: changed on another device to "Flat rent" while you were editing. Saving keeps yours.']);
  });

  it("the icon, as it is", () => {
    open();
    type("edit-rec-emoji", "🏢");
    merge(withRec({ emoji: "🔑" }));
    expect(lineUnder("edit-rec-emoji")).toEqual(["Icon: changed on another device to 🔑 while you were editing. Saving keeps yours."]);
  });

  it("a choice: the frequency, by its label", () => {
    open();
    fireEvent.change(box("edit-rec-freq"), { target: { value: "yearly" } });
    merge(withRec({ frequency: "quarterly" }));
    expect(lineUnder("edit-rec-freq")).toEqual(['Frequency: changed on another device to "Quarterly" while you were editing. Saving keeps yours.']);
  });

  it("a choice: the type, by its label", () => {
    open();
    press("Wants");
    merge(withRec({ bucket: "SAVINGS" }));
    expect(describedLines(screen.getByRole("button", { name: "Wants" }))).toEqual(['Changed on another device to "Savings" while you were editing. Saving keeps yours.']);
  });

  it("a choice: the category, by its label, and no category", () => {
    open();
    fireEvent.change(box("edit-rec-category"), { target: { value: "groceries" } });
    merge(withRec({ category: "utilities" }));
    expect(lineUnder("edit-rec-category")).toEqual(['Changed on another device to "Utilities" while you were editing. Saving keeps yours.']);
    merge(withRec({ category: undefined }));
    expect(lineUnder("edit-rec-category")).toEqual(['Changed on another device to "No category" while you were editing. Saving keeps yours.']);
  });

  it("a date: the start", () => {
    open();
    typeDate("edit-rec-start", "2026-02-01");
    merge(withRec({ startDate: "2026-03-01" }));
    expect(lineUnder("edit-rec-start")).toEqual(["Changed on another device to 01/03/2026 while you were editing. Saving keeps yours."]);
  });

  it("how it ends: a date, a total, and never", () => {
    open();
    press("📅 Date");
    typeDate("edit-rec-end", "2027-12-01");
    merge(withRec({ endDate: "2027-06-01" }));
    expect(lineUnder("edit-rec-end")).toEqual(["Changed on another device to end on 01/06/2027 while you were editing. Saving keeps yours."]);
    merge(withRec({ endDate: null, totalAmount: 6000 }));
    expect(lineUnder("edit-rec-end")).toEqual(["Changed on another device to end after $6,000.00 in total while you were editing. Saving keeps yours."]);
    cleanup();
    open(base({ ...RENT, endDate: "2027-06-01" }));
    typeDate("edit-rec-end", "2027-12-01");
    merge(withRec({ endDate: null }));
    expect(lineUnder("edit-rec-end")).toEqual(["Changed on another device to never end while you were editing. Saving keeps yours."]);
  });

  it("no line for a field not typed, though it changed; none when changed to what was typed", () => {
    open();
    type("edit-rec-amount", "550");
    merge(withRec({ amount: 550, frequency: "yearly", name: "Flat rent" }));
    expect(anyLine()).toEqual([]);
  });
});

/** The field's column: its label's box. */
const column = (id: string) => document.querySelector(`label[for="${id}"]`)!.parentElement!;
const placedUnderRow = (id: string) => {
  const line = document.getElementById(`${id}-elsewhere`)!;
  return { inColumn: column(id).contains(line), underRow: line.parentElement!.contains(column(id)) };
};
const saveButton = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
const finishUnder = (id: string) => (box(id).getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean)
  .map((i) => document.getElementById(i)?.textContent ?? "").filter((t) => /Finish the date/.test(t));

describe("a half-typed date: Save waits until it's whole, and the date says so (owner, 2026-12-09)", () => {
  it("the start: another device's doesn't replace it; Save is off until it's whole, then saves it", () => {
    open();
    type("edit-rec-start", "1");
    expect(saveButton().disabled).toBe(true);
    expect(finishUnder("edit-rec-start")).toEqual(["Finish the date to save."]);
    merge(withRec({ startDate: "2026-02-15", name: "Flat rent" }));
    expect(box("edit-rec-start").value).toBe("1");
    expect(lineUnder("edit-rec-start")).toEqual(["Changed on another device to 15/02/2026 while you were editing. Saving keeps yours."]);
    save();
    expect(writes).toHaveLength(0);
    type("edit-rec-start", "15");
    expect(saveButton().disabled).toBe(false);
    save();
    expect(recOf(writes[0])).toMatchObject({ startDate: "2026-01-15", name: "Flat rent" });
  });

  it("the end date: Save is off while it's half-typed; once it's no longer shown (Never), Save is on again", () => {
    open(base({ ...RENT, endDate: "2027-06-01" }));
    type("edit-rec-end", "1");
    expect(saveButton().disabled).toBe(true);
    expect(finishUnder("edit-rec-end")).toEqual(["Finish the date to save."]);
    press("∞ Never");
    expect(saveButton().disabled).toBe(false);
    save();
    expect(recOf(writes[0])).toMatchObject({ endDate: null, totalAmount: null });
  });
});

describe("under a row of narrow boxes, the lines sit full width under the row, each naming its field (owner, 2026-12-09)", () => {
  it("Icon and Name, Amount and Frequency", () => {
    open();
    type("edit-rec-emoji", "🏡"); type("edit-rec-name", "Home rent"); type("edit-rec-amount", "600");
    fireEvent.change(box("edit-rec-freq"), { target: { value: "yearly" } });
    merge(withRec({ emoji: "🔑", name: "Flat rent", amount: 550, frequency: "quarterly" }));
    for (const id of ["edit-rec-emoji", "edit-rec-name", "edit-rec-amount", "edit-rec-freq"]) expect(placedUnderRow(id)).toEqual({ inColumn: false, underRow: true });
    expect(lineUnder("edit-rec-freq")).toEqual(['Frequency: changed on another device to "Quarterly" while you were editing. Saving keeps yours.']);
  });
});
