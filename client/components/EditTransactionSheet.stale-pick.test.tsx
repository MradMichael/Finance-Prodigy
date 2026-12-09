// TODO 139 / AUDIT 2.4.186 (owner, session 69's follow-ups, P1-a, P1-b): in Edit entry, the debt on screen is the debt
// saved, for "Money borrowed for" and for "Linked debt". An entry whose debt wasn't in the list (two entries linked to one
// debt, from two devices; or the debt deleted) showed "Not a loan" / "Not linked" and kept the link on Save. The entry's
// own debt is now always listed ("A deleted debt" when it's gone), a second entry for the same debt is named, and a pick
// that leaves the list while the sheet is open counts as "Not a loan", with a line saying why.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import EditTransactionSheet from "./EditTransactionSheet";
import { ThemeProvider } from "../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials, type StoredDebt, type StoredTransaction } from "../lib/localData";

afterEach(cleanup);

const S23 = "The money for Visa is already recorded on another entry. This one won't be linked.";
const S24 = "That debt was deleted. This entry won't be linked.";
const S25 = "A deleted debt";
const S26 = "Another entry is also recorded as the money for Visa.";
const debt = (id: string, name: string): StoredDebt => ({ id, name, balance: 900, openingBalance: 900, apr: 0, minPayment: 0, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z" });
const VISA = debt("d1", "Visa"), CAR = debt("d2", "Car loan");
const receipt = (id: string, debtId: string | undefined, o: Partial<StoredTransaction> = {}): StoredTransaction =>
  ({ id, amount: 900, currency: "USD", bucket: "TRANSFER", description: "Borrowed", date: "2026-11-20", paymentMethod: "cash", ...(debtId ? { borrowedForDebtId: debtId } : {}), ...o }) as StoredTransaction;
const data = (o: Partial<LocalFinancials>) => ({ ...DEFAULT_DATA, income: 3000, debts: [VISA, CAR], transactions: [], ...o }) as LocalFinancials;

function open(tx: StoredTransaction, d: LocalFinancials) {
  const onChange = vi.fn<(x: LocalFinancials) => void>();
  const ui = (x: LocalFinancials) => <ThemeProvider><EditTransactionSheet transaction={tx} financials={x} onChange={onChange} onClose={vi.fn()} /></ThemeProvider>;
  const { rerender } = render(ui(d));
  return {
    change: (x: LocalFinancials) => rerender(ui(x)),
    save: () => { fireEvent.click(screen.getByRole("button", { name: "Save" })); return onChange.mock.calls.at(-1)![0].transactions.find((t) => t.id === tx.id)!; },
  };
}
const list = () => screen.queryByLabelText("Money borrowed for", { exact: true }) as HTMLSelectElement | null;
const linked = () => screen.queryByLabelText("Linked debt", { exact: true }) as HTMLSelectElement | null;
const shown = (s: HTMLSelectElement | null) => s!.options[s!.selectedIndex].textContent;
const options = (s: HTMLSelectElement | null) => [...s!.options].map((o) => o.textContent);
const touch = () => fireEvent.change(screen.getByLabelText("Description", { exact: true }), { target: { value: "Changed" } });

describe("two entries linked to the same debt", () => {
  const r1 = receipt("r1", "d1"), r2 = receipt("r2", "d1");
  it("shows the debt and says another entry is recorded for it; an untouched save keeps the link", () => {
    const { save } = open(r1, data({ transactions: [r1, r2] }));
    expect(shown(list())).toBe("Visa");
    expect(options(list())).toEqual(["Not a loan", "Visa", "Car loan"]);
    const line = screen.getByText(S26);
    expect(list()!.getAttribute("aria-describedby")).toBe(line.id);
    touch();
    expect(save().borrowedForDebtId).toBe("d1");
  });
  it("Not a loan removes it, and the line goes", () => {
    const { save } = open(r1, data({ transactions: [r1, r2] }));
    fireEvent.change(list()!, { target: { value: "" } });
    expect(screen.queryByText(S26)).toBeNull();
    expect(save().borrowedForDebtId).toBeUndefined();
  });
  it("no line when it's the only one, when the other is deleted, or for another debt", () => {
    open(r1, data({ transactions: [r1] }));
    expect(screen.queryByText(S26)).toBeNull();
    cleanup();
    open(r1, data({ transactions: [r1, { ...r2, deletedAt: "2026-11-21T00:00:00.000Z" }] }));
    expect(screen.queryByText(S26)).toBeNull();
    cleanup();
    open(r1, data({ transactions: [r1, receipt("r3", "d2")] }));
    expect(screen.queryByText(/also recorded/)).toBeNull();
  });
});

describe("its debt deleted", () => {
  const r1 = receipt("r1", "gone");
  it("shows A deleted debt; an untouched save keeps the link; no line", () => {
    const { save } = open(r1, data({ transactions: [r1] }));
    expect(shown(list())).toBe(S25);
    expect(options(list())).toEqual(["Not a loan", "Visa", "Car loan", S25]);
    expect(screen.queryByText(/won't be linked|also recorded/)).toBeNull();
    touch();
    expect(save().borrowedForDebtId).toBe("gone");
  });
  it("Not a loan removes it; another debt can be picked", () => {
    const a = open(r1, data({ transactions: [r1] }));
    fireEvent.change(list()!, { target: { value: "" } });
    expect(a.save().borrowedForDebtId).toBeUndefined();
    cleanup();
    const b = open(r1, data({ transactions: [r1] }));
    fireEvent.change(list()!, { target: { value: "d2" } });
    expect(b.save().borrowedForDebtId).toBe("d2");
  });
  it("A deleted debt isn't listed for an entry without one", () => {
    const plain = receipt("r1", undefined);
    open(plain, data({ transactions: [plain] }));
    expect(options(list())).toEqual(["Not a loan", "Visa", "Car loan"]);
  });
});

describe("a pick that leaves the list while the sheet is open", () => {
  const plain = receipt("r1", undefined);
  const pickVisa = () => {
    const d = data({ transactions: [plain] });
    const s = open(plain, d);
    fireEvent.change(list()!, { target: { value: "d1" } });
    expect(shown(list())).toBe("Visa");
    return { ...s, d };
  };
  it("its money recorded on another entry: Not a loan, a line, no link saved", () => {
    const { change, save, d } = pickVisa();
    change({ ...d, transactions: [plain, receipt("r2", "d1")] });
    expect(shown(list())).toBe("Not a loan");
    expect(screen.getByText(S23)).toBeTruthy();
    touch(); // TODO 151, PR 2: untouched otherwise, nothing is written
    expect(save().borrowedForDebtId).toBeUndefined();
  });
  it("its debt deleted: Not a loan, a line, no link saved", () => {
    const { change, save, d } = pickVisa();
    change({ ...d, debts: [CAR] });
    expect(shown(list())).toBe("Not a loan");
    expect(screen.getByText(S24)).toBeTruthy();
    touch(); // TODO 151, PR 2: untouched otherwise, nothing is written
    expect(save().borrowedForDebtId).toBeUndefined();
  });
  it("the line goes when another debt is picked, and that one is saved", () => {
    const { change, save, d } = pickVisa();
    change({ ...d, transactions: [plain, receipt("r2", "d1")] });
    fireEvent.change(list()!, { target: { value: "d2" } });
    expect(screen.queryByText(S23)).toBeNull();
    expect(save().borrowedForDebtId).toBe("d2");
  });
  it("the entry's own debt, deleted meanwhile, is still its own: A deleted debt, kept on save", () => {
    const own = receipt("r1", "d1");
    const d = data({ transactions: [own] });
    const { change, save } = open(own, d);
    change({ ...d, debts: [CAR] });
    expect(shown(list())).toBe(S25);
    touch(); // TODO 151, PR 2: untouched otherwise, nothing is written
    expect(save().borrowedForDebtId).toBe("d1");
  });
});

describe("Linked debt", () => {
  const spend = (debtId?: string): StoredTransaction => ({ id: "s1", amount: 50, currency: "USD", bucket: "NEEDS", description: "Payment", date: "2026-11-20", paymentMethod: "cash", ...(debtId ? { debtId } : {}) });
  it("of a deleted debt: shows A deleted debt, and an untouched save keeps it", () => {
    const t = spend("gone");
    const { save } = open(t, data({ transactions: [t] }));
    expect(shown(linked())).toBe(S25);
    touch();
    expect(save().debtId).toBe("gone");
  });
  it("Not linked removes it", () => {
    const t = spend("gone");
    const { save } = open(t, data({ transactions: [t] }));
    fireEvent.change(linked()!, { target: { value: "" } });
    expect(options(linked())).toEqual(["Not linked", "Visa", "Car loan", S25]); // still listed, so it can be picked again
    expect(save().debtId).toBeUndefined();
  });
  it("a live debt's list has no such option, and shows its name", () => {
    const t = spend("d1");
    open(t, data({ transactions: [t] }));
    expect(shown(linked())).toBe("Visa");
    expect(options(linked())).toEqual(["Not linked", "Visa", "Car loan"]);
  });
});
