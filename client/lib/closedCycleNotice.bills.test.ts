// docs/plans/audit-five-more.md, 3: a recurring bill from before payments were confirmed one by one is counted in its older
// cycles from its own amount, so editing it can move a closed cycle's totals.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { closedCyclesChanged } from "./closedCycleNotice";
import { periodTotals } from "./computeDashboard";
import { DEFAULT_DATA, planClose, type LocalFinancials, type StoredRecurring, type TrackedBalance } from "./localData";
import { asCycleKey } from "./period";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 26, 12, 0)); });
afterEach(() => { vi.useRealTimers(); });

const AUG = asCycleKey("2026-08"), OCT = asCycleKey("2026-10");
const TB: TrackedBalance = { id: "tb1", name: "Cash", paymentMethod: "cash", currency: "USD", startingBalance: 500, startingDate: "2026-07-01" };
const bill = (o: Partial<StoredRecurring> = {}): StoredRecurring => ({
  id: "r1", name: "Gym", emoji: "G", amount: 30, currency: "USD", frequency: "monthly", bucket: "WANTS", category: "fitness",
  startDate: "2026-06-05", endDate: null, totalAmount: null, createdAt: "2026-06-01T09:00:00.000Z", confirmCutoverDate: "2026-09-01", ...o,
}) as StoredRecurring;
const close = (d: LocalFinancials, key: typeof AUG): LocalFinancials =>
  ({ ...d, ...planClose(d, key, [{ tb: TB, actual: 500, actualUSD: 500, expectedAtClose: 500 }], [], new Date())! });
/** August closed, before the bill's payments were confirmed one by one, and October, after. */
const start = (r = bill()) => close(close({ ...DEFAULT_DATA, income: 3000, trackedBalances: [TB], recurring: [r] } as LocalFinancials, AUG), OCT);
const edit = (x: LocalFinancials, patch: Partial<StoredRecurring>): LocalFinancials => ({ ...x, recurring: x.recurring.map((r) => ({ ...r, ...patch })) });
const changed = (before: LocalFinancials, after: LocalFinancials) => closedCyclesChanged(before, after).map((c) => c.cycleKey);
const totals = (d: LocalFinancials) => periodTotals(d, AUG, new Date(2026, 7, 31));

const moves: [string, (x: LocalFinancials) => LocalFinancials][] = [
  ["a new amount", (x) => edit(x, { amount: 45 })],
  ["another currency", (x) => edit(x, { currency: "LBP" })],
  ["another type", (x) => edit(x, { bucket: "NEEDS" })],
  ["how often", (x) => edit(x, { frequency: "yearly" })],
  ["a start after it", (x) => edit(x, { startDate: "2026-09-05" })],
  ["the bill deleted", (x) => ({ ...x, recurring: [] })],
];
describe("names the closed cycle, and only the one that moved", () => {
  it.each(moves)("%s", (_name, change) => {
    const before = start(), after = change(before);
    expect(changed(before, after)).toEqual([AUG]);
    expect(totals(after)).not.toEqual(totals(before)); // the totals did move
  });
});

describe("nothing to say", () => {
  it("its name, icon, category or how it's paid", () => {
    const before = start(), after = edit(before, { name: "Pool", emoji: "P", category: "health", paymentMethod: "cash" });
    expect(changed(before, after)).toEqual([]);
    expect(totals(after)).toEqual(totals(before));
  });

  it("a bill whose payments are all confirmed one by one", () => {
    const before = start(bill({ confirmCutoverDate: undefined })), after = edit(before, { amount: 45 });
    expect(changed(before, after)).toEqual([]);
    expect(totals(after)).toEqual(totals(before));
  });

  it("the cycle isn't closed", () => {
    const before = { ...start(), periodCloses: [] };
    expect(changed(before, edit(before, { amount: 45 }))).toEqual([]);
  });
});
