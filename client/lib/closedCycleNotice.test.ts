// A change by hand that moves a closed cycle's totals (docs/plans/hand-changes-closed-cycle.md): which closed cycles it
// moves, and what ESSA says.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { closedCyclesChanged, CLOSED_TOTALS_SENTENCE } from "./closedCycleNotice";
import { periodTotals } from "./computeDashboard";
import { DEFAULT_DATA, planClose, reopenCycle, softDelete, undeleteTransaction, purgeTransaction, type LocalFinancials, type StoredTransaction, type TrackedBalance } from "./localData";
import { asCycleKey, type CycleKey } from "./period";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 26, 12, 0)); });
afterEach(() => { vi.useRealTimers(); });

const TB: TrackedBalance = { id: "tb1", name: "Cash", paymentMethod: "cash", currency: "USD", startingBalance: 1500, startingDate: "2026-10-26" };
const OCT = asCycleKey("2026-10"); // 26 October to 25 November
const NOV = asCycleKey("2026-11"); // 26 November to 25 December
const AT = "2026-12-26T10:00:00.000Z";
const tx = (id: string, date: string, extra: Partial<StoredTransaction> = {}): StoredTransaction =>
  ({ id, amount: 40, currency: "USD", bucket: "WANTS", description: id, date, paymentMethod: "cash", createdAt: `${date}T10:00:00.000Z`, ...extra }) as StoredTransaction;
const close = (d: LocalFinancials, key: CycleKey): LocalFinancials =>
  ({ ...d, ...planClose(d, key, [{ tb: d.trackedBalances[0], actual: 1500, actualUSD: 1500, expectedAtClose: 1500 }], [], new Date())! });
const IN = tx("in", "2026-12-10"), AFTER = tx("after", "2026-12-26");
const open = { ...DEFAULT_DATA, income: 3000, cycleStartDay: 26, transactions: [IN, AFTER], trackedBalances: [TB] } as LocalFinancials;
const d = () => close(open, NOV);
const both = () => close(close(open, OCT), NOV);
const add = (x: LocalFinancials, ...rows: StoredTransaction[]): LocalFinancials => ({ ...x, transactions: [...rows, ...x.transactions] });
const edit = (x: LocalFinancials, id: string, patch: Partial<StoredTransaction>): LocalFinancials => ({ ...x, transactions: x.transactions.map((t) => (t.id === id ? { ...t, ...patch, updatedAt: AT } : t)) });
const remove = (x: LocalFinancials, id: string): LocalFinancials => ({ ...x, transactions: x.transactions.map((t) => (t.id === id ? softDelete(x, t, AT) : t)) });
const changed = (before: LocalFinancials, after: LocalFinancials) => closedCyclesChanged(before, after).map((c) => c.cycleKey);

describe("a change that moves a closed cycle's totals", () => {
  const cases: [string, (x: LocalFinancials) => LocalFinancials][] = [
    ["an entry added", (x) => add(x, tx("new", "2026-12-01"))],
    ["income added", (x) => add(x, tx("gift", "2026-12-01", { bucket: "INCOME" }))],
    ["the amount edited", (x) => edit(x, "in", { amount: 55 })],
    ["the type edited", (x) => edit(x, "in", { bucket: "NEEDS" })],
    ["the currency edited", (x) => edit(x, "in", { currency: "LBP" })],
    ["the date moved out of the cycle", (x) => edit(x, "in", { date: "2026-12-26" })],
    ["the date moved into the cycle", (x) => edit(x, "after", { date: "2026-12-25" })],
    ["an entry deleted", (x) => remove(x, "in")],
  ];
  it.each(cases)("%s", (_name, change) => {
    const before = d(), after = change(before);
    expect(changed(before, after)).toEqual([NOV]);
    expect(periodTotals(after, NOV, new Date())).not.toEqual(periodTotals(before, NOV, new Date())); // the totals did move
  });

  it("a deleted entry restored", () => {
    const deleted = remove(d(), "in");
    expect(changed(deleted, undeleteTransaction(deleted, "in", AT))).toEqual([NOV]);
  });

  it("a date moved from one closed cycle to another names both, the earlier first", () => {
    const before = both();
    expect(changed(before, edit(before, "in", { date: "2026-11-01" }))).toEqual([OCT, NOV]);
  });
});

describe("nothing to say", () => {
  const same: [string, (x: LocalFinancials) => LocalFinancials][] = [
    ["no change to the entries", (x) => ({ ...x, income: 3100 })],
    ["an entry in the cycle you're in", (x) => add(x, tx("new", "2026-12-26"))],
    ["a description, a category or a note edited", (x) => edit(x, "in", { description: "Lunch", category: "dining", paymentNote: "x" })],
    ["a transfer, which is in no total", (x) => add(x, tx("move", "2026-12-01", { bucket: "TRANSFER" }))],
    ["an entry with no amount", (x) => add(x, tx("blank", "2026-12-01", { amount: null }))],
    ["a statement's rows: the review has already said it", (x) => add(x, tx("row", "2026-12-01", { statementImportId: "i1" }))],
  ];
  it.each(same)("%s", (_name, change) => { const before = d(); expect(changed(before, change(before))).toEqual([]); });

  it("a deleted entry deleted permanently", () => {
    const deleted = remove(d(), "in");
    expect(changed(deleted, { ...deleted, transactions: deleted.transactions.map((t) => (t.id === "in" ? purgeTransaction(t) : t)) })).toEqual([]);
  });

  it("no cycle closed, or the close reopened", () => {
    expect(changed(open, remove(open, "in"))).toEqual([]);
    const reopened = { ...d(), ...reopenCycle(d(), NOV, new Date())! };
    expect(changed(reopened, remove(reopened, "in"))).toEqual([]);
  });

  it("closing and reopening a cycle say so themselves", () => {
    const before = add(open, tx("fix", "2026-12-02"));
    expect(changed(before, close(before, NOV))).toEqual([]);
    expect(changed(d(), { ...remove(d(), "in"), ...reopenCycle(d(), NOV, new Date())! })).toEqual([]);
  });
});

it("an imported row edited later is a change by hand", () => {
  const before = add(d(), tx("row", "2026-12-01", { statementImportId: "i1" }));
  expect(changed(before, edit(before, "row", { amount: 5 }))).toEqual([NOV]);
});

it("the sentence, for one cycle, two and three", () => {
  expect(CLOSED_TOTALS_SENTENCE(["26 Nov – 25 Dec 2026"])).toBe("That changed the totals of 26 Nov – 25 Dec 2026, a cycle you've closed.");
  expect(CLOSED_TOTALS_SENTENCE(["A", "B"])).toBe("That changed the totals of A and B, cycles you've closed.");
  expect(CLOSED_TOTALS_SENTENCE(["A", "B", "C"])).toBe("That changed the totals of A, B and C, cycles you've closed.");
});
