// Savings held in a tracked balance count once (docs/plans/savings-kept-in.md; audit of 25 December, 2.6). A goal or the
// safety net can say which tracked balance its money sits in: net worth then counts it there, and saving into it raises it.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeDashboard, computeHoldingsByCurrency, trackedBalanceExpected, trackedBalanceExpectedAsOf, trackedBalanceNowOf } from "./computeDashboard";
import {
  DEFAULT_DATA, buildDebtPaymentTx, buildEfAdjustmentTx, buildGoalContributionTx, buildGoalCorrectionTx, migrateFinancials,
  type LocalFinancials, type StoredGoal, type StoredTransaction, type TrackedBalance,
} from "./localData";
import { mergeFinancials } from "./syncMerge";
import { seenOf, settingValue } from "./syncSeen";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-20T12:00:00")); });
afterEach(() => vi.useRealTimers());

const START = { startingDate: "2026-12-01", startingAt: new Date("2026-12-01T09:00:00").toISOString() };
const neo: TrackedBalance = { id: "tb-neo", name: "Neo card", paymentMethod: "card", cardId: "c1", startingBalance: 5000, currency: "USD", ...START };
const cash: TrackedBalance = { id: "tb-cash", name: "Cash", paymentMethod: "cash", startingBalance: 400, currency: "USD", ...START };
const trip: StoredGoal = { id: "g1", name: "Seoul trip", emoji: "✈", targetAmount: 4000, currentAmount: 1000, openingAmount: 1000, currency: "USD", targetDate: "2027-07-01", createdAt: "2026-01-01T00:00:00.000Z" };
let n = 0;
const tx = (o: Partial<StoredTransaction>): StoredTransaction =>
  ({ id: `t${n++}`, amount: 200, currency: "USD", bucket: "SAVINGS", description: "Saving", date: "2026-12-10", paymentMethod: "card", cardId: "c1", createdAt: "2026-12-10T10:00:00.000Z", ...o }) as StoredTransaction;
const data = (o: Partial<LocalFinancials> = {}): LocalFinancials =>
  migrateFinancials({ ...JSON.parse(JSON.stringify(DEFAULT_DATA)), income: 2000, emergencyFundBalance: 3000, emergencyFundOpeningBalance: 3000, trackedBalances: [neo, cash], ...o });
const worth = (d: LocalFinancials) => computeDashboard(d).netWorth;
const nowIn = (d: LocalFinancials, id: string) => computeDashboard(d).balanceChecks.find((b) => b.id === id)!.nowNative;

describe("net worth", () => {
  it("counts a safety net that sits in a tracked balance once: $5,400 held, not $8,400", () => {
    expect(worth(data()).total).toBe(8400); // not said: both are counted, as before
    const w = worth(data({ safetyNetKeptIn: "tb-neo" }));
    expect(w.total).toBe(5400);
    expect(w.breakdown.assets.map((i) => [i.name, i.shown])).toEqual([["Neo card", 5000], ["Cash", 400]]);
    expect(w.breakdown.assets[0].includes).toEqual([{ name: "Safety net", native: 3000, currency: "USD" }]);
  });

  it("counts a goal kept in a tracked balance once, and one kept somewhere else on its own", () => {
    const other: StoredGoal = { ...trip, id: "g2", name: "Laptop", openingAmount: 500, currentAmount: 500, keptIn: null };
    const w = worth(data({ emergencyFundOpeningBalance: 0, emergencyFundBalance: 0, goals: [{ ...trip, keptIn: "tb-neo" }, other] }));
    expect(w.total).toBe(5900);
    expect(w.breakdown.assets.map((i) => i.name)).toEqual(["Neo card", "Laptop", "Cash"]);
    expect(w.breakdown.assets[0].includes).toEqual([{ name: "Seoul trip", native: 1000, currency: "USD" }]);
  });

  it("a balance that's gone, has no figure or has no rate can't hold it: the money counts on its own", () => {
    expect(worth(data({ safetyNetKeptIn: "tb-gone" })).total).toBe(8400);
    expect(worth(data({ safetyNetKeptIn: "tb-neo", trackedBalances: [{ ...neo, startingBalance: null }, cash] })).total).toBe(3400);
    expect(worth(data({ safetyNetKeptIn: "tb-neo", trackedBalances: [{ ...neo, currency: "JPY" }, cash] })).total).toBe(3400);
  });

  it("kept in cash that came out below zero, which net worth leaves out, it counts on its own", () => {
    expect(worth(data({ safetyNetKeptIn: "tb-cash", trackedBalances: [{ ...cash, startingBalance: -50 }] })).total).toBe(3000);
  });

  it("goes by what the balance holds when that's less than what's kept in it, and says so", () => {
    const w = worth(data({ safetyNetKeptIn: "tb-neo", trackedBalances: [{ ...neo, startingBalance: 1200 }] }));
    expect(w.total).toBe(1200);
    expect(w.breakdown.keptShort).toEqual([{ name: "Neo card", holds: 1200, kept: 3000 }]);
    expect(worth(data({ safetyNetKeptIn: "tb-neo" })).breakdown.keptShort).toEqual([]);
  });

  it("names what hasn't said where it's kept, only while a tracked balance could hold it", () => {
    const names = (d: LocalFinancials) => worth(d).breakdown.keptUnsaid.map((i) => i.name);
    expect(names(data({ goals: [trip] }))).toEqual(["Safety net", "Seoul trip"]);
    expect(names(data({ goals: [{ ...trip, keptIn: null }], safetyNetKeptIn: "tb-neo" }))).toEqual([]);
    expect(names(data({ goals: [trip], trackedBalances: [] }))).toEqual([]);
    expect(names(data({ goals: [trip], trackedBalances: [{ ...neo, startingBalance: 0 }] }))).toEqual([]);
    expect(names(data({ goals: [{ ...trip, openingAmount: 0 }], safetyNetKeptIn: "tb-gone" }))).toEqual(["Safety net"]); // its balance was deleted
  });
});

describe("saving into it", () => {
  const kept = (transactions: StoredTransaction[], o: Partial<LocalFinancials> = {}) => data({ safetyNetKeptIn: "tb-neo", transactions, ...o });

  it("from the balance it sits in: the money never left, so neither the balance nor net worth moves", () => {
    const saving = [tx({ efAmount: 200 })];
    expect(nowIn(data({ transactions: saving }), "tb-neo")).toBe(4800); // not said: it left the card, as before
    expect(nowIn(kept(saving), "tb-neo")).toBe(5000);
    expect(worth(kept(saving)).total).toBe(5400);
  });

  it("from cash: cash goes down, the balance it sits in goes up, and net worth stays", () => {
    const d = kept([tx({ efAmount: 200, paymentMethod: "cash", cardId: undefined })]);
    expect([nowIn(d, "tb-cash"), nowIn(d, "tb-neo")]).toEqual([200, 5200]);
    expect(worth(d).total).toBe(5400);
  });

  it("a goal's payment does the same", () => {
    const goal = { ...trip, keptIn: "tb-neo" };
    const paid = buildGoalContributionTx(goal, 150, 89_500, { paymentMethod: "cash", date: "2026-12-10" });
    const d = data({ goals: [goal], transactions: [paid] });
    expect([nowIn(d, "tb-cash"), nowIn(d, "tb-neo")]).toEqual([250, 5150]);
  });

  it("only part of the entry went to the safety net: that part goes in", () => {
    expect(nowIn(kept([tx({ amount: 300, efAmount: 100 })]), "tb-neo")).toBe(4800);
  });

  it("paid with Other says nothing of where it came from, so the balance stays as it was", () => {
    expect(nowIn(kept([tx({ efAmount: 200, paymentMethod: "other", cardId: undefined })]), "tb-neo")).toBe(5000);
  });

  it("a correction to what's saved moves no money", () => {
    const goal = { ...trip, keptIn: "tb-neo" };
    const d = data({ goals: [goal], safetyNetKeptIn: "tb-neo", transactions: [buildEfAdjustmentTx(500), buildGoalCorrectionTx(goal, 300)] });
    expect(nowIn(d, "tb-neo")).toBe(5000);
  });

  it("spending from the safety net leaves the balance it was paid from once", () => {
    const d = kept([tx({ bucket: "NEEDS", description: "Car repair", efAmount: -200 })]);
    expect(nowIn(d, "tb-neo")).toBe(4800);
    expect(worth(d).total).toBe(5200);
  });

  it("before the balance's last check it's already in its figure", () => {
    expect(nowIn(kept([tx({ efAmount: 200, date: "2026-11-20", paymentMethod: "cash", cardId: undefined })]), "tb-neo")).toBe(5000);
  });

  it("a deleted entry puts nothing in", () => {
    expect(nowIn(kept([tx({ efAmount: 200, deletedAt: "2026-12-11T09:00:00.000Z" })]), "tb-neo")).toBe(5000);
  });

  it("lira saved in a lira balance stays exact, never turned into dollars and back", () => {
    const lira: TrackedBalance = { ...neo, currency: "LBP", startingBalance: 50_000_000 };
    const saved = tx({ amount: 1_234_567, currency: "LBP", efAmount: 13.79, paymentMethod: "cash", cardId: undefined });
    expect(nowIn(kept([saved], { trackedBalances: [lira], lbpRateLog: [{ from: "2026-01-01", value: 89_500 }], lbpRate: 89_500 }), "tb-neo")).toBe(51_234_567);
  });

  it("every reading of the balance agrees, and the one as of a day stops at that day", () => {
    const d = kept([tx({ efAmount: 200, paymentMethod: "cash", cardId: undefined })]);
    expect(trackedBalanceExpected(neo, d)).toBe(5200);
    expect(trackedBalanceNowOf(neo, d).native).toBe(5200);
    expect(trackedBalanceExpectedAsOf(neo, d, new Date("2026-12-15T23:59:59").toISOString())).toBe(5200);
    expect(trackedBalanceExpectedAsOf(neo, d, new Date("2026-12-05T23:59:59").toISOString())).toBe(5000);
  });
});

// Kept outside the tracked balances, what the safety net covers comes to the balance that paid, and leaves with the payment
// (docs/plans/safety-net-spent-once.md).
describe("spending from a safety net kept apart", () => {
  const repair = (o: Partial<StoredTransaction> = {}) => tx({ bucket: "NEEDS", description: "Car repair", efAmount: -200, ...o });
  const apart = (transactions: StoredTransaction[], o: Partial<LocalFinancials> = {}) => data({ safetyNetKeptIn: null, transactions, ...o });
  const byCash = { paymentMethod: "cash", cardId: undefined } as const;

  it("takes $200 off net worth, not $400: the card that paid stays as it was", () => {
    const d = apart([repair()]);
    expect(nowIn(d, "tb-neo")).toBe(5000);
    expect(worth(d).total).toBe(8200);
    expect(worth(d).breakdown.assets.map((i) => [i.name, i.shown])).toEqual([["Neo card", 5000], ["Safety net", 2800], ["Cash", 400]]);
  });

  it("paid in cash, the same", () => {
    const d = apart([repair(byCash)]);
    expect([nowIn(d, "tb-cash"), nowIn(d, "tb-neo")]).toEqual([400, 5000]);
    expect(worth(d).total).toBe(8200);
  });

  it("covering part of a payment, the rest still leaves the card", () => {
    const d = apart([repair({ amount: 325, efAmount: -300 })]);
    expect(nowIn(d, "tb-neo")).toBe(4975);
    expect(worth(d).total).toBe(8075);
  });

  it("a share typed larger than the payment never raises the card", () => {
    expect(nowIn(apart([repair({ amount: 100, efAmount: -300 })]), "tb-neo")).toBe(5000);
  });

  it("paying a debt from it leaves net worth where it was, for a card's bill too", () => {
    const debt = { id: "d1", name: "Visa bill", balance: 1000, openingBalance: 1000, apr: 0, minPayment: 50, currency: "USD" } as unknown as LocalFinancials["debts"][number];
    for (const bucket of ["NEEDS", "TRANSFER"] as const) {
      const paid = buildDebtPaymentTx(debt, 200, bucket, 89_500, { efAmount: -200, paymentMethod: "card", cardId: "c1", date: "2026-12-10" });
      const d = apart([paid], { debts: [debt] });
      expect(nowIn(d, "tb-neo")).toBe(5000);
      expect(worth(d).total).toBe(worth(apart([], { debts: [debt] })).total);
    }
  });

  it("kept in a balance with no figure or no rate, net worth counts it on its own, so the same holds", () => {
    const other: TrackedBalance = { ...neo, id: "tb-other", name: "Other bank", cardId: "c2" };
    for (const gap of [{ startingBalance: null }, { currency: "JPY" }]) {
      const d = data({ safetyNetKeptIn: "tb-other", trackedBalances: [neo, cash, { ...other, ...gap }], transactions: [repair()] });
      expect(nowIn(d, "tb-neo")).toBe(5000);
      expect(worth(d).total).toBe(8200);
    }
  });

  it("kept in another tracked balance, the card that paid goes down, once", () => {
    const d = data({ safetyNetKeptIn: "tb-neo", transactions: [repair(byCash)] });
    expect([nowIn(d, "tb-cash"), nowIn(d, "tb-neo")]).toEqual([200, 5000]);
    expect(worth(d).total).toBe(5200);
  });

  it("until it's said where it's kept, nothing changes, and a deleted balance is no answer", () => {
    expect(worth(data({ transactions: [repair()] })).total).toBe(8000);
    expect(worth(data({ safetyNetKeptIn: "tb-gone", transactions: [repair()] })).total).toBe(8000);
  });

  it("saving into it, a correction, Other, a deleted entry and one before the last check bring nothing to the card", () => {
    expect(nowIn(apart([tx({ efAmount: 200 })]), "tb-neo")).toBe(4800);
    expect(nowIn(apart([
      buildEfAdjustmentTx(-500), repair({ paymentMethod: "other", cardId: undefined }),
      repair({ deletedAt: "2026-12-11T09:00:00.000Z" }), repair({ date: "2026-11-20" }),
    ]), "tb-neo")).toBe(5000);
  });

  it("paid in lira, the lira balance stays exact", () => {
    const lira: TrackedBalance = { ...neo, currency: "LBP", startingBalance: 50_000_000 };
    const d = apart([repair({ amount: 1_234_567, currency: "LBP", efAmount: -13.79 })], { trackedBalances: [lira], lbpRateLog: [{ from: "2026-01-01", value: 89_500 }], lbpRate: 89_500 });
    expect(nowIn(d, "tb-neo")).toBe(50_000_000);
  });

  it("with two cash balances, only the one the entry belongs to", () => {
    const lira: TrackedBalance = { ...cash, id: "tb-lira", name: "Cash LBP", currency: "LBP", startingBalance: 9_000_000 };
    const d = apart([repair(byCash)], { trackedBalances: [cash, lira] });
    expect([nowIn(d, "tb-cash"), nowIn(d, "tb-lira")]).toEqual([400, 9_000_000]);
  });

  it("every reading of the balance agrees, and the one as of a day stops at that day", () => {
    const d = apart([repair({ amount: 325, efAmount: -300 })]);
    expect(trackedBalanceExpected(neo, d)).toBe(4975);
    expect(trackedBalanceNowOf(neo, d).native).toBe(4975);
    expect(trackedBalanceExpectedAsOf(neo, d, new Date("2026-12-15T23:59:59").toISOString())).toBe(4975);
    expect(trackedBalanceExpectedAsOf(neo, d, new Date("2026-12-05T23:59:59").toISOString())).toBe(5000);
  });
});

it("the Currency screen's holdings count a goal kept in a tracked balance once", () => {
  expect(computeHoldingsByCurrency(data({ goals: [trip] }), 89_500).usdAssets).toBe(6400);
  expect(computeHoldingsByCurrency(data({ goals: [{ ...trip, keptIn: "tb-neo" }] }), 89_500).usdAssets).toBe(5400);
});

describe("on two devices", () => {
  it("where the safety net is kept travels with its target", () => {
    expect(settingValue(data({ safetyNetKeptIn: "tb-neo" }), "efTarget")).toEqual({ emergencyFundTargetMonths: 6, safetyNetKeptIn: "tb-neo" });
    expect(settingValue(data({ safetyNetKeptIn: null }), "efTarget")).toEqual({ emergencyFundTargetMonths: 6, safetyNetKeptIn: null });
  });

  it("two copies of one card's balance collapse into one: what was kept in the dropped one follows", () => {
    const side = (card: string, balance: string, o: Partial<LocalFinancials>) => data({
      cards: [{ id: card, type: "Visa", last4: "4242", label: "Visa •••• 4242" }] as LocalFinancials["cards"],
      trackedBalances: [{ ...neo, id: balance, cardId: card }], ...o,
    });
    const before = data({ trackedBalances: [] });
    const here = side("c1", "tb-1", {});
    const there = side("c2", "tb-2", { safetyNetKeptIn: "tb-2", goals: [{ ...trip, keptIn: "tb-2" }] });
    for (const [a, b] of [[here, there], [there, here]]) {
      const m = mergeFinancials(a, b, new Date("2026-12-20T12:00:00Z"), seenOf(before)).data;
      expect(m.trackedBalances.map((x) => x.id)).toEqual(["tb-1"]);
      expect([m.safetyNetKeptIn, ...m.goals.map((g) => g.keptIn)]).toEqual(["tb-1", "tb-1"]);
    }
  });
});
