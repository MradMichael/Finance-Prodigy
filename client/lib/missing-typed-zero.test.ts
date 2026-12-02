// TODO 152 (the owner's question, 2026-12-02): after PR A, a merge brings a row back to "missing" where one side still
// holds it as stored and the other holds #36's 0. The rule that decides it is the sync's own (plan H 5b): per row, a side
// whose row is exactly what this device last saw on the server (its fingerprint: every field, the edit time included) did
// not change it, so the other side's row is taken. A 0 typed on purpose is an edit: it moves the row's edit time, so it never
// matches that record and is never the side that "didn't change". Tracked balances follow their own rule (the later check-in
// wins), and a check-in is how a figure is typed there.
// Two ways a typed 0 can still go back to missing, both the sync's rule for any edit, not for a 0: Profile's manual "Push"
// (an override: it replaces the server's copy without merging); and a device with NO record of its last sync (its first sync
// since plan H, session 5, or after its storage lost the record), whose first merge keeps its own goals, debts and recurring
// payments and says "may differ from your other device" (pinned at the end).
import { describe, it, expect } from "vitest";
import { mergeFinancials } from "./syncMerge";
import { seenOf } from "./syncSeen";
import { detectNonTransactionDivergence } from "./syncService";
import { DEFAULT_DATA, edited, type LocalFinancials } from "./localData";

const T0 = new Date("2026-12-02T10:00:00.000Z");
const AT = "2026-11-20T09:00:00.000Z";
const LOAN = { id: "d1", name: "Birch loan", openingBalance: null, balance: null, apr: 5, minPayment: 50, currency: "USD", createdAt: AT, updatedAt: AT };
const BIKE = { id: "g1", name: "Cedar bike", emoji: "B", targetAmount: null, currentAmount: 0, openingAmount: 0, currency: "USD", targetDate: "2027-03-01", createdAt: AT, updatedAt: AT };
const RENT = { id: "r1", name: "Dune rent", emoji: "R", amount: null, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: "2026-06-15", endDate: null, totalAmount: null, createdAt: AT, updatedAt: AT };
const WALLET = { id: "b1", name: "Elm wallet", paymentMethod: "cash", currency: "USD", startingBalance: null, startingDate: "2026-11-01" };
const acct = (o: object) => ({ ...DEFAULT_DATA, income: 3000, ...o }) as unknown as LocalFinancials;

const AS_STORED = acct({ debts: [LOAN], goals: [BIKE], recurring: [RENT], trackedBalances: [WALLET] });
/** What #36 saved: the same rows with 0, no edit time moved. */
const SAVED_BY_36 = acct({ debts: [{ ...LOAN, openingBalance: 0, balance: 0 }], goals: [{ ...BIKE, targetAmount: 0 }], recurring: [{ ...RENT, amount: 0 }], trackedBalances: [{ ...WALLET, startingBalance: 0 }] });
/** A 0 typed on purpose, after #36: through the edit sheets (each stamps the edit time) and a check-in for the balance. */
const TYPED_AT = "2026-12-01T21:00:00.000Z";
const TYPED = acct({
  debts: [edited({ ...LOAN, openingBalance: 0, balance: 0 }, TYPED_AT)],
  goals: [edited({ ...BIKE, targetAmount: 0 }, TYPED_AT)],
  recurring: [edited({ ...RENT, amount: 0 }, TYPED_AT)],
  trackedBalances: [{ ...WALLET, startingBalance: 0, startingAt: TYPED_AT, startingDate: "2026-12-01", actualBalance: 0, actualBalanceDate: TYPED_AT }],
});
const figures = (d: LocalFinancials) => [d.debts[0].openingBalance, d.goals[0].targetAmount, d.recurring[0].amount, d.trackedBalances[0].startingBalance];
const merged = (local: LocalFinancials, server: LocalFinancials, seenFrom: LocalFinancials | null) => figures(mergeFinancials(local, server, T0, seenFrom ? seenOf(seenFrom) : null).data);

describe("#36's 0, with no edit: the side still holding the row as stored is taken", () => {
  it("this device holds #36's 0, its record is #36's read: the server's row as stored comes back", () => {
    expect(merged(SAVED_BY_36, AS_STORED, SAVED_BY_36)).toEqual([null, null, null, null]);
  });
  it("this device still holds it as stored, its record is #36's read: it stays", () => {
    expect(merged(AS_STORED, SAVED_BY_36, SAVED_BY_36)).toEqual([null, null, null, null]);
  });
  it("this device holds #36's 0, its record is from before #36: the record says this device changed it, so its 0 stays (the balance's rule takes the stored one)", () => {
    expect(merged(SAVED_BY_36, AS_STORED, AS_STORED)).toEqual([0, 0, 0, null]);
  });
});

describe("a 0 typed on purpose after #36 is never restored to missing", () => {
  it.each([
    ["typed here; the server still holds it as stored; the record is #36's read", TYPED, AS_STORED, SAVED_BY_36],
    ["typed here; the server still holds it as stored; the record is from before #36", TYPED, AS_STORED, AS_STORED],
    ["typed on the other device; this one still holds it as stored", AS_STORED, TYPED, AS_STORED],
    ["typed on the other device; this one holds #36's 0", SAVED_BY_36, TYPED, SAVED_BY_36],
    ["typed here; no record of a last sync on this device", TYPED, AS_STORED, null],
  ])("%s", (_w, local, server, seenFrom) => {
    expect(merged(local, server, seenFrom)).toEqual([0, 0, 0, 0]);
  });
});

describe("the two ways it can, both the sync's rule for any edit", () => {
  it("this device uploaded its typed 0, and the server's row is the stored one again: only a push that skipped the merge (Profile's manual Push) leaves it so, and the server's is taken", () => {
    expect(merged(TYPED, AS_STORED, TYPED)).toEqual([null, null, null, 0]);
  });
  it("a device with no record of its last sync keeps its own goals, debts and recurring payments, and the merge says they may differ; the balance's check-in is taken", () => {
    expect(merged(AS_STORED, TYPED, null)).toEqual([null, null, null, 0]);
    expect(detectNonTransactionDivergence(AS_STORED, TYPED)).toEqual(expect.arrayContaining(["goals", "debts", "recurring items"]));
  });
});
