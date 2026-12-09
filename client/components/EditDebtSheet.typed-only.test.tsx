// TODO 151 (owner-approved 2026-12-07): Edit debt follows Edit asset's rule (TODO 145), field by field. Balance already did
// (TODO 147); name, APR, minimum and opened date were captured at opening and written back by every Save, with an edit time.
//   - An untouched box shows the debt as it is now; Save writes only the fields typed that differ from the debt at Save;
//     nothing changed writes nothing and stamps nothing.
//   - A box typed into and then emptied keeps today's meaning: an emptied APR or minimum is 0 (missing stays missing).
//   - Q1 (owner): a field typed here and also changed on another device says so under it, before Save.
// Money in the debt's own currency (USD here); APR in percent.
import { describe, it, expect, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import EditDebtSheet from "./EditDebtSheet";
import { ThemeProvider } from "../contexts/ThemeContext";
import { DEFAULT_DATA, derivedDebtBalance, type LocalFinancials, type StoredDebt, type StoredTransaction } from "../lib/localData";

afterEach(cleanup);

const LOAN = { id: "d1", name: "Car loan", openingBalance: 5000, balance: 5000, apr: 9, minPayment: 150, currency: "USD", openedDate: "2026-01-01", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-11-01T09:00:00.000Z" } as StoredDebt;
const paid = (id: string, amount: number): StoredTransaction =>
  ({ id, date: "2026-11-03", amount, currency: "USD", bucket: "NEEDS", description: "Car loan payment", debtId: "d1", createdAt: "2026-11-03T09:00:00.000Z" }) as StoredTransaction;
const base = (d: StoredDebt = LOAN, transactions: StoredTransaction[] = []) => ({ ...DEFAULT_DATA, income: 3000, debts: [d], transactions }) as LocalFinancials;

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
    const debt = data.debts.find((x) => x.id === "d1");
    return (
      <ThemeProvider>
        {shown && debt ? <EditDebtSheet debt={debt} financials={data} onChange={(n) => { writes.push(n); current = n; set(n); }} onClose={() => { closes++; setShown(false); }} /> : null}
      </ThemeProvider>
    );
  }
  render(<Live />);
}
const merge = (f: (d: LocalFinancials) => LocalFinancials) => act(() => setData(f(current)));
const withDebt = (patch: Partial<StoredDebt>) => (d: LocalFinancials) => ({ ...d, debts: d.debts.map((x) => ({ ...x, ...patch, updatedAt: "2026-11-05T09:00:00.000Z" })) });
const withEntry = (t: StoredTransaction) => (d: LocalFinancials) => ({ ...d, transactions: [t, ...d.transactions] });

const box = (id: string) => document.getElementById(id) as HTMLInputElement;
const type = (id: string, v: string) => fireEvent.change(box(id), { target: { value: v } });
const typeDate = (id: string, iso: string) => fireEvent.change(box(id).parentElement!.querySelector('input[type="date"]')!, { target: { value: iso } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));
const debtOf = (d: LocalFinancials) => d.debts[0];
const lineUnder = (id: string) => {
  const ids = (box(id).getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);
  return ids.map((i) => document.getElementById(i)?.textContent ?? "").filter((t) => /another device/.test(t));
};
const anyLine = () => document.body.textContent?.match(/[^.]*another device[^.]*\./g) ?? [];

describe("an untouched box follows the debt as it is now", () => {
  it("APR, minimum and opened date another device changed show in their boxes", () => {
    open();
    merge(withDebt({ apr: 12, minPayment: 200, openedDate: "2026-02-01" }));
    expect(box("edit-debt-apr").value).toBe("12");
    expect(box("edit-debt-min").value).toBe("200");
    expect(box("edit-debt-opened").value).toBe("01");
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
    type("edit-debt-name", "Car loan");
    type("edit-debt-apr", "9");
    type("edit-debt-min", "150");
    save();
    expect(writes).toHaveLength(0);
  });

  it("APR typed while another device changed the minimum: the APR written, the other device's minimum kept", () => {
    open();
    merge(withDebt({ minPayment: 200 }));
    type("edit-debt-apr", "11");
    save();
    expect(writes).toHaveLength(1);
    expect(debtOf(writes[0])).toMatchObject({ apr: 11, minPayment: 200, name: "Car loan", openedDate: "2026-01-01" });
    expect(debtOf(writes[0]).updatedAt).not.toBe("2026-11-05T09:00:00.000Z");
  });

  it("the name typed while another device changed the opened date: the other device's date kept", () => {
    open();
    merge(withDebt({ openedDate: "2026-02-01" }));
    type("edit-debt-name", "Car loan (BLOM)");
    save();
    expect(debtOf(writes[0])).toMatchObject({ name: "Car loan (BLOM)", openedDate: "2026-02-01" });
  });

  it("a payment another device added while the sheet was open: Save untouched writes no correction", () => {
    open();
    merge(withEntry(paid("p1", 500)));
    type("edit-debt-name", "Car loan (BLOM)");
    save();
    expect(writes[0].transactions.map((t) => t.id)).toEqual(["p1"]);
    expect(derivedDebtBalance(debtOf(writes[0]), writes[0].transactions, writes[0])).toBe(4500);
  });

  it("a Balance typed alone: one correction entry; the debt itself isn't written or stamped", () => {
    open();
    type("edit-debt-balance", "4200");
    save();
    expect(writes).toHaveLength(1);
    expect(writes[0].transactions).toHaveLength(1);
    expect(debtOf(writes[0])).toBe(debtOf(base())); // the same record, untouched
  });

  it("an emptied APR is still 0", () => {
    open();
    type("edit-debt-apr", "");
    save();
    expect(debtOf(writes[0]).apr).toBe(0);
  });

  it("an emptied minimum is still 0", () => {
    open();
    type("edit-debt-min", "");
    save();
    expect(debtOf(writes[0]).minPayment).toBe(0);
  });

  it("a missing APR, emptied, stays missing: nothing written", () => {
    open(base({ ...LOAN, apr: null }));
    type("edit-debt-apr", "5");
    type("edit-debt-apr", "");
    save();
    expect(writes).toHaveLength(0);
  });
});

describe("a field typed here and also changed on another device says so under it, before Save", () => {
  it("percent: the APR", () => {
    open();
    type("edit-debt-apr", "11");
    expect(anyLine()).toEqual([]);
    merge(withDebt({ apr: 12.5 }));
    expect(lineUnder("edit-debt-apr")).toEqual(["APR: changed on another device to 12.5% while you were editing. Saving keeps yours."]);
    save();
    expect(debtOf(writes[0]).apr).toBe(11);
  });

  it("money: the minimum", () => {
    open();
    type("edit-debt-min", "175");
    merge(withDebt({ minPayment: 200 }));
    expect(lineUnder("edit-debt-min")).toEqual(["Min/mo: changed on another device to $200.00 while you were editing. Saving keeps yours."]);
  });

  it("money: the Balance, when a payment arrives after it was typed", () => {
    open();
    type("edit-debt-balance", "4200");
    merge(withEntry(paid("p1", 500)));
    expect(lineUnder("edit-debt-balance")).toEqual(["Balance: changed on another device to $4,500.00 while you were editing. Saving keeps yours."]);
  });

  it("text: the name, quoted", () => {
    open();
    type("edit-debt-name", "Car loan (BLOM)");
    merge(withDebt({ name: "BLOM car loan" }));
    expect(lineUnder("edit-debt-name")).toEqual(['Changed on another device to "BLOM car loan" while you were editing. Saving keeps yours.']);
  });

  it("a date, and a date cleared", () => {
    open();
    typeDate("edit-debt-opened", "2026-03-01");
    merge(withDebt({ openedDate: "2026-02-01" }));
    expect(lineUnder("edit-debt-opened")).toEqual(["Changed on another device to 01/02/2026 while you were editing. Saving keeps yours."]);
    merge(withDebt({ openedDate: undefined }));
    expect(lineUnder("edit-debt-opened")).toEqual(["Cleared on another device while you were editing. Saving keeps yours."]);
  });

  it("no line for a field not typed, though it changed; none when changed to what was typed", () => {
    open();
    type("edit-debt-apr", "12");
    merge(withDebt({ apr: 12, minPayment: 200 }));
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
  it("another device's opened date doesn't replace it; Save is off until it's whole, then saves it", () => {
    open();
    type("edit-debt-opened", "1");
    expect(saveButton().disabled).toBe(true);
    expect(finishUnder("edit-debt-opened")).toEqual(["Finish the date to save."]);
    merge(withDebt({ openedDate: "2026-02-15", minPayment: 200 }));
    expect(box("edit-debt-opened").value).toBe("1");
    expect(lineUnder("edit-debt-opened")).toEqual(["Changed on another device to 15/02/2026 while you were editing. Saving keeps yours."]);
    save();
    expect(writes).toHaveLength(0);
    type("edit-debt-opened", "15");
    expect(saveButton().disabled).toBe(false);
    expect(finishUnder("edit-debt-opened")).toEqual([]);
    save();
    expect(debtOf(writes[0])).toMatchObject({ openedDate: "2026-01-15", minPayment: 200 });
  });
});

describe("under a row of narrow boxes, the lines sit full width under the row, each naming its field (owner, 2026-12-09)", () => {
  it("Balance, APR and Min/mo", () => {
    open();
    type("edit-debt-balance", "4200"); type("edit-debt-apr", "11"); type("edit-debt-min", "175");
    merge(withDebt({ apr: 12.5, minPayment: 200 }));
    merge(withEntry(paid("p1", 500)));
    for (const id of ["edit-debt-balance", "edit-debt-apr", "edit-debt-min"]) expect(placedUnderRow(id)).toEqual({ inColumn: false, underRow: true });
    expect(lineUnder("edit-debt-min")).toEqual(["Min/mo: changed on another device to $200.00 while you were editing. Saving keeps yours."]);
  });
});
