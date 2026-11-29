// TODO 139 / AUDIT 2.4.186 (owner, session 69's follow-ups, P1-a): on the entry form, the debt on screen in "Money borrowed
// for" is the debt saved. A pick whose debt leaves the list while the form is open (its money recorded on another entry,
// by a sync or by Edit entry; or the debt deleted) showed "Not a loan" but still saved the link, or vanished without a
// word. It now counts as "Not a loan" for both, and a line says why for as long as the form holds the lost pick, so
// another debt can be picked. And "Record as a loan" moves the focus to the list it fills in, instead of dropping it.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import InputPanel from "../InputPanel";
import { computeDashboard } from "../../lib/computeDashboard";
import { buildMonthlyReport } from "../../lib/monthlyReport";
import { DEFAULT_DATA, type LocalFinancials, type StoredDebt, type StoredTransaction } from "../../lib/localData";
import type { CycleKey } from "../../lib/period";

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 10, 29, 12, 0), toFake: ["Date"] }); }); // 29 November 2026
afterEach(() => { cleanup(); vi.useRealTimers(); });

const S23 = "The money for Visa is already recorded on another entry. This one won't be linked.";
const S24 = "That debt was deleted. This entry won't be linked.";
let latest: LocalFinancials;
let setData: (d: LocalFinancials) => void;
function Harness({ initial }: { initial: LocalFinancials }) {
  const [d, setD] = useState(initial);
  latest = d;
  setData = setD;
  return <InputPanel financials={d} dashData={computeDashboard(d)} onChange={setD} onEdit={vi.fn()} onPay={vi.fn()} />;
}
const debt = (id: string, name: string): StoredDebt => ({ id, name, balance: 900, openingBalance: 900, apr: 0, minPayment: 0, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z" });
const VISA = debt("d1", "Visa"), CAR = debt("d2", "Car loan");
const RECEIPT: StoredTransaction = { id: "r9", amount: 900, currency: "USD", bucket: "TRANSFER", description: "Borrowed: Visa", date: "2026-11-20", paymentMethod: "cash", borrowedForDebtId: "d1" };
const start = (o: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, cards: [], debts: [VISA, CAR], transactions: [], ...o }) as LocalFinancials;
const tile = (text: string) => screen.getAllByRole("button").find((b) => b.getAttribute("aria-pressed") !== null && b.textContent?.includes(text))!;
const type = (id: string, v: string) => fireEvent.change(document.getElementById(id)!, { target: { value: v } });
const add = () => fireEvent.click(screen.getByRole("button", { name: /\+ Add entry/ }));
const list = () => screen.queryByLabelText("Money borrowed for", { exact: true }) as HTMLSelectElement | null;
const shown = () => list()!.options[list()!.selectedIndex].textContent;
const pick = (v: string) => fireEvent.change(list()!, { target: { value: v } });
const receivedElsewhere = () => act(() => setData({ ...latest, transactions: [RECEIPT, ...latest.transactions] }));
const deleted = () => act(() => setData({ ...latest, debts: latest.debts.filter((d) => d.id !== "d1") }));
function pickVisa(initial = start()) {
  render(<Harness initial={initial} />);
  fireEvent.click(tile("Transfer"));
  type("tx-amount", "75");
  type("tx-desc", "From Visa");
  pick("d1");
  expect(shown()).toBe("Visa");
}

describe("a pick whose debt leaves the list while the form is open", () => {
  it("its money recorded on another entry: the list says Not a loan, a line says why, and no link is saved", () => {
    pickVisa();
    expect(screen.queryByText(S23)).toBeNull();
    receivedElsewhere();
    expect(shown()).toBe("Not a loan");
    const line = screen.getByText(S23);
    expect(line.getAttribute("role")).toBe("status");
    expect(list()!.getAttribute("aria-describedby")).toBe(line.id);
    add();
    expect(latest.transactions[0]).toMatchObject({ bucket: "TRANSFER", amount: 75, description: "From Visa" });
    expect(latest.transactions[0].borrowedForDebtId).toBeUndefined();
    const r = buildMonthlyReport(latest, "2026-11" as CycleKey, new Date(2026, 10, 29, 12));
    expect(r.paidBackAndBorrowed.lines).toEqual([{ label: "Borrowed: Visa", usd: 900 }, { label: "Paid back", usd: 75 }]);
    expect(screen.queryByText(S23)).toBeNull(); // the form was cleared
  });

  it("its debt deleted: Not a loan, a line says so, and no link is saved", () => {
    pickVisa();
    deleted();
    expect(shown()).toBe("Not a loan");
    expect(screen.getByText(S24)).toBeTruthy();
    add();
    expect(latest.transactions[0].borrowedForDebtId).toBeUndefined();
  });

  it("the line stays while the form is open, and another debt can be picked: that one is saved", () => {
    pickVisa();
    receivedElsewhere();
    type("tx-amount", "80");
    type("tx-desc", "From Visa, again");
    expect(screen.getByText(S23)).toBeTruthy();
    pick("d2");
    expect(screen.queryByText(S23)).toBeNull();
    expect(shown()).toBe("Car loan");
    add();
    expect(latest.transactions[0]).toMatchObject({ amount: 80, borrowedForDebtId: "d2" });
  });

  it("if the other entry's link goes away, the pick is back, on screen and saved", () => {
    pickVisa();
    receivedElsewhere();
    act(() => setData({ ...latest, transactions: [{ ...RECEIPT, deletedAt: "2026-11-29T10:00:00.000Z" }] }));
    expect(shown()).toBe("Visa");
    expect(screen.queryByText(S23)).toBeNull();
    add();
    expect(latest.transactions[0].borrowedForDebtId).toBe("d1");
  });
});

describe("no line", () => {
  it("for a listed debt, A new debt, or Not a loan", () => {
    pickVisa();
    receivedElsewhere();
    for (const v of ["d2", "new", ""]) {
      pick(v);
      expect(screen.queryByText(/won't be linked/)).toBeNull();
    }
  });

  it("A new debt is unaffected by what happens to the others", () => {
    pickVisa();
    pick("new");
    receivedElsewhere();
    deleted();
    expect(shown()).toBe("A new debt");
    add();
    expect(latest.debts.map((d) => d.name)).toEqual(["Car loan", "From Visa"]);
    expect(latest.transactions[0].borrowedForDebtId).toBe(latest.debts[1].id);
  });

  it("on another type, or split across currencies; a lost pick isn't saved there either", () => {
    pickVisa();
    receivedElsewhere();
    fireEvent.click(screen.getByRole("button", { name: "Split across USD and LBP?" }));
    expect(screen.queryByText(S23)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Split across USD and LBP$/ }));
    expect(screen.getByText(S23)).toBeTruthy();
    fireEvent.click(tile("Income"));
    expect(screen.queryByText(S23)).toBeNull();
    add();
    expect(latest.transactions[0]).toMatchObject({ bucket: "INCOME" });
    expect(latest.transactions[0].borrowedForDebtId).toBeUndefined();
  });
});

describe("the focus after Record as a loan", () => {
  const ask = (desc: string) => {
    render(<Harness initial={start()} />);
    fireEvent.click(tile("Income"));
    type("tx-amount", "75");
    type("tx-desc", desc);
    const b = screen.getByRole("button", { name: "Record as a loan" });
    b.focus();
    fireEvent.click(b);
  };
  it("goes to the list it filled in (a named debt)", () => {
    ask("Visa refund");
    expect(shown()).toBe("Visa");
    expect(document.activeElement).toBe(list());
  });
  it("and for A new debt", () => {
    ask("Loan from Dad");
    expect(shown()).toBe("A new debt");
    expect(document.activeElement).toBe(list());
  });
  it("picking Transfer by its tile doesn't move the focus", () => {
    render(<Harness initial={start()} />);
    tile("Transfer").focus();
    fireEvent.click(tile("Transfer"));
    expect(document.activeElement).toBe(tile("Transfer"));
  });
});
