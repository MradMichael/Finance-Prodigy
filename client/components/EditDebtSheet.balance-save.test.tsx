// TODO 147 (AUDIT 2.4.195, owner-approved 2026-11-30, B1 (a)): Edit debt's Balance is saved by Save only, as a correction
// entry, in the same write as the other fields. It used to be saved when its box was left: Cancel kept it, and an emptied
// box read as 0, so emptying it and pressing Cancel paid the debt off. An empty box changes nothing; a typed 0 is still 0.
import { describe, it, expect, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import EditDebtSheet from "./EditDebtSheet";
import { ThemeProvider } from "../contexts/ThemeContext";
import { DEFAULT_DATA, derivedDebtBalance, debtPayoff, type LocalFinancials, type StoredDebt, type StoredTransaction } from "../lib/localData";

afterEach(cleanup);

const LOAN = { id: "d1", name: "Car loan", openingBalance: 3000, balance: 3000, apr: 9, minPayment: 150, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z" } as StoredDebt;
const PAID_500 = { id: "p1", date: "2026-03-10", amount: 500, currency: "USD", bucket: "NEEDS", description: "Car loan payment", debtId: "d1", createdAt: "2026-03-10T09:00:00.000Z" } as StoredTransaction;

/** The sheet as the page opens it: it closes for real, and can be opened again. */
function open(debt: StoredDebt = LOAN, transactions: StoredTransaction[] = []) {
  const writes: LocalFinancials[] = [];
  let now = { ...DEFAULT_DATA, income: 3000, debts: [debt], transactions } as LocalFinancials;
  function Harness() {
    const [data, setData] = useState(now);
    const [shown, setShown] = useState(true);
    return (
      <ThemeProvider>
        <button onClick={() => setShown(true)}>open again</button>
        {shown && <EditDebtSheet debt={data.debts[0]} financials={data} onChange={(d) => { writes.push(d); now = d; setData(d); }} onClose={() => setShown(false)} />}
      </ThemeProvider>
    );
  }
  render(<Harness />);
  return { writes, balance: () => derivedDebtBalance(now.debts[0], now.transactions, now), payoff: () => debtPayoff(now.debts[0], now.transactions, now), rows: () => now.transactions };
}
const box = () => document.getElementById("edit-debt-balance") as HTMLInputElement;
const type = (v: string) => fireEvent.change(box(), { target: { value: v } });
const leave = () => fireEvent.blur(box());
const isOpen = () => screen.queryByRole("dialog") !== null;
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const save = () => press("Save");
const WAYS: [string, () => void][] = [
  ["Cancel", () => press("Cancel")],
  ["the X", () => press("Close")],
  ["Escape", () => fireEvent.keyDown(document, { key: "Escape" })],
];
const tapOutside = () => fireEvent.click(screen.getByRole("dialog").closest(".fixed")!);

describe("only Save saves the Balance", () => {
  it("leaving the box saves nothing, and what was typed stays in it", () => {
    const { writes } = open();
    type("2500");
    leave();
    expect(writes).toHaveLength(0);
    expect(box().value).toBe("2500");
  });

  for (const [name, close] of WAYS) {
    it(`typed, left, then ${name}: nothing is saved, and the sheet opens again with the stored balance`, () => {
      const { writes, balance } = open();
      type("2500");
      leave();
      close();
      expect(isOpen()).toBe(false);
      expect(writes).toHaveLength(0);
      expect(balance()).toBe(3000);
      press("open again");
      expect(box().value).toBe("3000");
    });

    it(`typed and not left, then ${name}: nothing is saved`, () => {
      const { writes, balance } = open();
      type("2500");
      close();
      expect(writes).toHaveLength(0);
      expect(balance()).toBe(3000);
    });
  }

  // TODO 146: a tap outside doesn't close a changed sheet.
  it("typed, left, then a tap outside: nothing is saved, and the sheet stays with what was typed", () => {
    const { writes, balance } = open();
    type("2500");
    leave();
    tapOutside();
    expect(isOpen()).toBe(true);
    expect(box().value).toBe("2500");
    expect(writes).toHaveLength(0);
    expect(balance()).toBe(3000);
  });

  it("typed, then Save: one correction entry, stated from the balance that was shown, and the sheet closes", () => {
    const { writes, balance, rows } = open();
    type("2500");
    leave();
    save();
    expect(writes).toHaveLength(1);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ amount: 0, currency: "USD", debtId: "d1", debtAdjustment: 500, correction: { account: "debt", stated: 2500, base: 3000 } });
    expect(balance()).toBe(2500);
    expect(isOpen()).toBe(false);
  });

  it("a Balance and a name are saved in one write", () => {
    const { writes, balance } = open();
    type("3400");
    fireEvent.change(screen.getByLabelText("Name", { exact: true }), { target: { value: "Car loan (BLOM)" } });
    save();
    expect(writes).toHaveLength(1);
    expect(writes[0].debts[0]).toMatchObject({ name: "Car loan (BLOM)", openingBalance: 3000, balance: 3000 });
    expect(writes[0].transactions).toHaveLength(1);
    expect(balance()).toBe(3400);
  });

  it("the correction is added to the entries there are, and counts the payments already made", () => {
    const { rows, balance } = open(LOAN, [PAID_500]);
    expect(box().value).toBe("2500");
    type("2000");
    save();
    expect(rows().map((t) => t.id).slice(1)).toEqual(["p1"]);
    expect(rows()[0]).toMatchObject({ debtAdjustment: 500, correction: { account: "debt", stated: 2000, base: 2500 } });
    expect(balance()).toBe(2000);
  });

  it("typed twice, then Save: one correction, to the last figure", () => {
    const { rows, balance } = open();
    type("2500");
    leave();
    type("2600");
    leave();
    save();
    expect(rows()).toHaveLength(1);
    expect(balance()).toBe(2600);
  });

  it("a lira debt is corrected in lira", () => {
    const { rows, balance } = open({ ...LOAN, currency: "LBP", openingBalance: 89_500_000, balance: 89_500_000 });
    type("90000000");
    save();
    expect(rows()[0]).toMatchObject({ currency: "LBP", debtAdjustment: -500_000, correction: { account: "debt", stated: 90_000_000, base: 89_500_000 } });
    expect(balance()).toBe(90_000_000);
  });

  it("with a blank name Save saves nothing, the Balance included", () => {
    const { writes } = open();
    type("2500");
    fireEvent.change(screen.getByLabelText("Name", { exact: true }), { target: { value: "  " } });
    save();
    expect(writes).toHaveLength(0);
    expect(isOpen()).toBe(true);
    expect(box().value).toBe("2500");
  });

  it("the box not touched, or the same figure typed: Save writes no correction", () => {
    const a = open();
    save();
    expect(a.rows()).toHaveLength(0);
    expect(a.writes).toHaveLength(0); // TODO 151: nothing changed, nothing written
    cleanup();
    const b = open();
    type("2500");
    type("3000");
    leave();
    save();
    expect(b.rows()).toHaveLength(0);
  });
});

describe("an empty box changes nothing", () => {
  for (const [name, close] of WAYS) {
    it(`emptied, left, then ${name}: nothing is saved (it paid the debt off)`, () => {
      const { writes, balance, payoff } = open();
      type("");
      leave();
      close();
      expect(writes).toHaveLength(0);
      expect(balance()).toBe(3000);
      expect(payoff().paidOff).toBe(false);
    });
  }

  it("emptied, left, then a tap outside: nothing is saved, and the sheet stays (it paid the debt off)", () => {
    const { writes, balance, payoff } = open();
    type("");
    leave();
    tapOutside();
    expect(isOpen()).toBe(true);
    expect(writes).toHaveLength(0);
    expect(balance()).toBe(3000);
    expect(payoff().paidOff).toBe(false);
  });

  for (const left of [true, false]) {
    it(`emptied${left ? ", left" : ""}, then Save: the other fields are saved, with no correction`, () => {
      const { writes, balance, payoff, rows } = open();
      type("");
      if (left) leave();
      fireEvent.change(screen.getByLabelText("Name", { exact: true }), { target: { value: "Renamed" } });
      save();
      expect(writes).toHaveLength(1);
      expect(writes[0].debts[0].name).toBe("Renamed");
      expect(rows()).toHaveLength(0);
      expect(balance()).toBe(3000);
      expect(payoff().paidOff).toBe(false);
    });
  }

  it("emptied and left, the box shows the balance again, not an empty 0", () => {
    open(LOAN, [PAID_500]);
    type("");
    expect(box().value).toBe("");
    leave();
    expect(box().value).toBe("2500");
  });

  it("typed after being emptied, then Save: the typed figure is saved", () => {
    const { balance } = open();
    type("");
    leave();
    type("2700");
    save();
    expect(balance()).toBe(2700);
  });

  it("a typed 0 is still 0: Save records the debt as paid off, with one correction", () => {
    const { writes, balance, payoff, rows } = open();
    type("0");
    leave();
    expect(writes).toHaveLength(0);
    expect(box().value).toBe("0");
    save();
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ debtAdjustment: 3000, correction: { account: "debt", stated: 0, base: 3000 } });
    expect(balance()).toBe(0);
    expect(payoff().paidOff).toBe(true);
  });

  it("a negative figure is 0, as before", () => {
    const { rows, balance } = open();
    type("-50");
    save();
    expect(rows()[0]).toMatchObject({ correction: { stated: 0, base: 3000 } });
    expect(balance()).toBe(0);
  });

  it("a paid-off debt's box emptied and saved stays paid off, with no entry", () => {
    const { rows, payoff } = open(LOAN, [{ ...PAID_500, amount: 3000 }]);
    expect(box().value).toBe("0");
    type("");
    save();
    expect(rows()).toHaveLength(1);
    expect(payoff().paidOff).toBe(true);
  });
});
