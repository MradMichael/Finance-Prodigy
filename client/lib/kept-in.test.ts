// Savings held in a tracked balance count once (docs/plans/savings-kept-in.md; audit of 25 December, 2.6). A goal or the
// safety net can say which tracked balance its money sits in: net worth then counts it there, and saving into it raises it.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeDashboard, computeHoldingsByCurrency, trackedBalanceExpected, trackedBalanceExpectedAsOf, trackedBalanceNowOf } from "./computeDashboard";
import {
  DEFAULT_DATA, buildEfAdjustmentTx, buildGoalContributionTx, buildGoalCorrectionTx, migrateFinancials,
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
