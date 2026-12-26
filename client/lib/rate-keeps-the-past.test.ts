// docs/plans/rate-keeps-the-past.md: a new lira rate never changes what earlier days and closed cycles were worth, also when
// the account had no rate recorded for them yet (it set its first rate in a later cycle than its first entries).
import { describe, it, expect } from "vitest";
import { DEFAULT_DATA, recordRateEdit, rateOn, makeToUSDOn, makeToUSDForMonth, type LocalFinancials, type StoredTransaction } from "./localData";
import { periodTotals } from "./computeDashboard";
import { asCycleKey, type CycleHistory } from "./period";

const spend = (id: string, amount: number, date: string) => ({ id, amount, currency: "LBP", bucket: "WANTS", category: "dining", description: id, date }) as StoredTransaction;
const at = (iso: string) => new Date(`${iso}T12:00:00`);
const history = (...h: [string, number][]) => h.map(([ym, value]) => ({ ym: asCycleKey(ym), value })) as CycleHistory;
/** What Home does after a change: the current cycle's history entry takes the live rate. */
const snapshot = (d: LocalFinancials, ym: string) => ({ ...d, lbpRateHistory: [...(d.lbpRateHistory ?? []).filter((h) => h.ym !== ym), ...history([ym, d.lbpRate])] }) as LocalFinancials;
const base = (o: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, cycleStartDay: 26, income: 1000, lbpRate: 89_500, ...o }) as LocalFinancials;
const log = (d: LocalFinancials) => d.lbpRateLog!.map(({ from, value }) => ({ from, value }));

describe("the audit's account: a cycle closed before the account had a rate of its own", () => {
  const dinner = spend("dinner", 2_685_000, "2026-12-05"); // $30.00 at 89,500
  const before = base({ transactions: [dinner], lbpRateHistory: history(["2026-12", 89_500]) });
  const wants = (d: LocalFinancials) => periodTotals(d, asCycleKey("2026-11"), at("2026-12-26")).wants;

  it("premise: the entry is $30.00, and it's in the closed cycle's Spent", () => {
    expect(makeToUSDOn(before)(2_685_000, "LBP", "2026-12-05")).toBeCloseTo(30, 6);
    expect(wants(before)).toBeCloseTo(30, 6);
  });

  it("a rate set on the cycle's first day leaves it at $30.00, not $26.85", () => {
    const after = snapshot(recordRateEdit(before, 100_000, at("2026-12-26")), "2026-12");
    expect(makeToUSDOn(after)(2_685_000, "LBP", "2026-12-05")).toBeCloseTo(30, 6);
    expect(wants(after)).toBeCloseTo(30, 6);
    expect(rateOn(after, "2026-12-26")).toBe(100_000);
  });

  it("and so does one set later in the cycle, and a second one after it", () => {
    let after = snapshot(recordRateEdit(before, 100_000, at("2026-12-30")), "2026-12");
    after = snapshot(recordRateEdit(after, 120_000, at("2027-01-10")), "2026-12");
    expect(wants(after)).toBeCloseTo(30, 6);
    expect([rateOn(after, "2026-12-28"), rateOn(after, "2027-01-02"), rateOn(after, "2027-01-10")]).toEqual([89_500, 100_000, 120_000]);
  });

  it("a closed cycle's recurring lira bill keeps its rate too", () => {
    const after = snapshot(recordRateEdit(before, 100_000, at("2026-12-26")), "2026-12");
    expect(makeToUSDForMonth(after)(895_000, "LBP", asCycleKey("2026-11"))).toBeCloseTo(10, 6);
    expect(makeToUSDForMonth(after)(1_000_000, "LBP", asCycleKey("2026-12"))).toBeCloseTo(10, 6);
  });
});

describe("cycles with a rate of their own keep it", () => {
  it("an account with a history and no log: each cycle's own rate, before and after the edit", () => {
    const d = base({ lbpRate: 90_000, lbpRateHistory: history(["2026-09", 80_000], ["2026-10", 85_000], ["2026-12", 90_000]) });
    const days = ["2026-08-01", "2026-09-26", "2026-10-25", "2026-10-26", "2026-11-30", "2026-12-26", "2027-01-04"];
    const was = days.map((x) => rateOn(d, x));
    expect(was).toEqual([90_000, 80_000, 80_000, 85_000, 85_000, 90_000, 90_000]); // premise
    const after = snapshot(recordRateEdit(d, 100_000, at("2027-01-05")), "2026-12");
    expect(days.map((x) => rateOn(after, x))).toEqual(was);
    expect(rateOn(after, "2027-01-05")).toBe(100_000);
  });

  it("an account whose log starts partway: the days before it are kept at what they were", () => {
    const d = base({ lbpRate: 95_000, lbpRateLog: [{ from: "2026-11-26", value: 95_000 }], lbpRateHistory: history(["2026-11", 95_000], ["2026-12", 95_000]) });
    const after = snapshot(recordRateEdit(d, 100_000, at("2027-01-05")), "2026-12");
    expect([rateOn(after, "2026-10-01"), rateOn(after, "2026-12-01")]).toEqual([95_000, 95_000]);
  });
});

it("the rate before the first one is recorded once, from the start, as another currency's first rate is", () => {
  const once = recordRateEdit(base(), 100_000, at("2026-12-26"));
  expect(log(once)).toEqual([{ from: "1970-01-01", value: 89_500 }, { from: "2026-12-26", value: 100_000 }]);
  const twice = recordRateEdit(once, 110_000, at("2027-01-10"));
  expect(log(twice)).toEqual([{ from: "1970-01-01", value: 89_500 }, { from: "2026-12-26", value: 100_000 }, { from: "2027-01-10", value: 110_000 }]);
});

it("an entry typed after the edit for a day before it takes that day's rate", () => {
  const after = recordRateEdit(base(), 100_000, at("2026-12-26"));
  expect(makeToUSDOn(after)(895_000, "LBP", "2025-03-01")).toBeCloseTo(10, 6);
});
