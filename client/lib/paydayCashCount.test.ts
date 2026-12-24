// A cash count on payday (owner, 24 Dec 2026: "Continue the improvement"; the net worth thread's cash idea; plan
// docs/plans/payday-cash-count.md). In the first week of a cycle, Home suggests counting the cash balances not counted
// since payday, so a missed cash entry shows up while it's still easy to remember.
import { describe, it, expect } from "vitest";
import { cashToCount, cashCountLine } from "./paydayCashCount";
import { DEFAULT_DATA, type LocalFinancials, type TrackedBalance } from "./localData";

const tb = (o: Partial<TrackedBalance>): TrackedBalance => ({ id: "b1", name: "Cash", paymentMethod: "cash", currency: "USD", startingBalance: 100, startingDate: "2026-11-01", ...o });
const d = (trackedBalances: TrackedBalance[], o: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, income: 2000, trackedBalances, ...o }) as LocalFinancials;
const on = new Date(2026, 11, 1, 9); // payday, the 1st

describe("the cash Home suggests counting on payday", () => {
  it("each cash balance not counted since payday, by name", () => {
    const x = d([tb({}), tb({ id: "b2", name: "Cash LBP", currency: "LBP", actualBalanceDate: new Date(2026, 10, 15).toISOString() })]);
    expect(cashToCount(x, on)).toEqual(["Cash", "Cash LBP"]);
  });

  it("not one counted since payday, nor a card or bank balance", () => {
    const x = d([tb({ actualBalanceDate: new Date(2026, 11, 1, 8).toISOString() }), tb({ id: "b3", name: "Visa", paymentMethod: "card", cardId: "c1" })]);
    expect(cashToCount(x, on)).toEqual([]);
  });

  it("only in the first week of the cycle, and only with income set", () => {
    expect(cashToCount(d([tb({})]), new Date(2026, 11, 8, 9))).toEqual([]);
    expect(cashToCount(d([tb({})], { income: 0 }), on)).toEqual([]);
  });

  it("says which, in one line", () => {
    expect(cashCountLine(["Cash"])).toBe("Payday is a good time to count Cash, so a missed entry shows up while you still remember it.");
    expect(cashCountLine(["Cash", "Cash LBP"])).toBe("Payday is a good time to count Cash and Cash LBP, so a missed entry shows up while you still remember it.");
  });
});
