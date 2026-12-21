// TODO 171, A, PR 3 (A2; owner, 2026-12-11; built on the reading approved 2026-12-12; window widened to 14 days by
// the owner on 2026-12-14): a salary that arrives up to 14 days before payday counts in the period it starts. The salary is never an entry: Setup's income counts for each
// period by its key (incomeForCycle), and "Salary paid into" adds it to that balance on payday (salaryCreditUSD).
// A2 records the day it really came, for the period it belongs to. Its income stays that period's; only the day the
// balance receives it moves to the day it came, and it isn't credited again on payday. Period dates don't move, and
// spending in the early days stays in the period it falls in.
// Perturbations (each turns a test here red): crediting the old period's income; crediting on both days; accepting
// 15 days early; ignoring the balance's baseline day for an early salary.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  DEFAULT_DATA, CURRENT_SCHEMA_VERSION, migrateFinancials, PAYDAY_LOG_FROM_START, SALARY_EARLY_MAX_DAYS,
  salaryDayFor, earlySalaryPatch, notEarlyPatch, earlySalaryFor,
  type LocalFinancials, type TrackedBalance,
} from "./localData";
import { computeDashboard, salaryCreditUSD, trackedBalanceExpectedAsOf } from "./computeDashboard";
import { asCycleKey } from "./period";
import { SETTING_FIELDS, settingValue } from "./syncSeen";

const NOW = new Date(2026, 11, 24, 12, 0); // 24 December 2026, local noon: 3 days before the 27th payday
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });

const visa: TrackedBalance = {
  id: "tb-visa", name: "Visa •••• 4821", paymentMethod: "card", cardId: "c1", startingBalance: 500,
  startingDate: "2026-11-01", startingAt: new Date(2026, 10, 1, 9).toISOString(), currency: "USD",
};

function data(over: Partial<LocalFinancials> = {}): LocalFinancials {
  return {
    ...DEFAULT_DATA, income: 3200, cycleStartDay: 27, paydayLog: [{ fromKey: PAYDAY_LOG_FROM_START, day: 27 }],
    trackedBalances: [visa], salaryIntoBalanceId: "tb-visa", transactions: [], ...over,
  } as LocalFinancials;
}
const DEC = asCycleKey("2026-12"); // the period 27 Dec 2026 - 26 Jan 2027
const early = (day: string, key = DEC) => data({ salaryArrivals: [{ key, day }] });

describe("A2: the day the salary reaches its balance", () => {
  it("without an early salary, it's the period's first day (payday)", () => {
    expect(salaryDayFor(data(), DEC)).toBe("2026-12-27");
  });

  it("an early salary 1 to 14 days before payday is credited the day it came", () => {
    expect(salaryDayFor(early("2026-12-22"), DEC)).toBe("2026-12-22");
    expect(salaryDayFor(early("2026-12-19"), DEC)).toBe("2026-12-19"); // 8 days
    expect(salaryDayFor(early("2026-12-13"), DEC)).toBe("2026-12-13"); // 14 days: the limit
    expect(salaryDayFor(early("2026-12-26"), DEC)).toBe("2026-12-26"); // 1 day
    expect(SALARY_EARLY_MAX_DAYS).toBe(14);
  });

  it("15 days early, on payday or after it isn't early: payday stands", () => {
    expect(salaryDayFor(early("2026-12-12"), DEC)).toBe("2026-12-27");
    expect(salaryDayFor(early("2026-12-27"), DEC)).toBe("2026-12-27");
    expect(salaryDayFor(early("2026-12-29"), DEC)).toBe("2026-12-27");
  });

  it("an early salary of another period moves nothing here", () => {
    expect(salaryDayFor(early("2026-11-22", asCycleKey("2026-11")), DEC)).toBe("2026-12-27");
  });
});

describe("A2: Salary paid into", () => {
  it("credits it the day it came, not again on payday", () => {
    const d = early("2026-12-22");
    expect(salaryCreditUSD(visa, d, "2026-12-21")).toBe(3200); // 27 Nov only
    expect(salaryCreditUSD(visa, d, "2026-12-22")).toBe(3200 * 2);
    expect(salaryCreditUSD(visa, d, "2026-12-27")).toBe(3200 * 2); // not a third time on payday
    expect(salaryCreditUSD(visa, d, "2027-01-15")).toBe(3200 * 2);
  });

  it("without one, payday credits it as before", () => {
    expect(salaryCreditUSD(visa, data(), "2026-12-24")).toBe(3200);
    expect(salaryCreditUSD(visa, data(), "2026-12-27")).toBe(3200 * 2);
  });

  it("Balance check's expected figure has it today", () => {
    const expected = (d: LocalFinancials) => computeDashboard(d).balanceChecks.find((b) => b.id === "tb-visa")!.expected;
    expect(expected(data())).toBe(500 + 3200);
    expect(expected(early("2026-12-22"))).toBe(500 + 3200 * 2);
  });

  it("the old period's close holds it, as the balance does", () => {
    const d = early("2026-12-22");
    expect(trackedBalanceExpectedAsOf(visa, d, new Date(2026, 11, 26, 23, 59, 59).toISOString())).toBe(500 + 3200 * 2);
  });

  it("a balance entered after it came already holds it", () => {
    const later = { ...visa, startingDate: "2026-12-23", startingAt: new Date(2026, 11, 23, 9).toISOString() };
    const d = { ...early("2026-12-22"), trackedBalances: [later] };
    expect(salaryCreditUSD(later, d, "2027-01-10")).toBe(0);
  });
});

describe("A2: the income stays in the period it starts", () => {
  it("this period's income and figures are the same with and without it", () => {
    const without = computeDashboard(data());
    const withIt = computeDashboard(early("2026-12-22"));
    expect(withIt.month.income).toBe(without.month.income);
    expect(withIt.month.netCashFlow).toBe(without.month.netCashFlow);
  });

  it("from payday on, the new period counts it, once", () => {
    vi.setSystemTime(new Date(2026, 11, 28, 12));
    const without = computeDashboard(data());
    const withIt = computeDashboard(early("2026-12-22"));
    expect(withIt.month.income).toBe(3200);
    expect(withIt.month.income).toBe(without.month.income);
  });
});

describe("A2: saying it came early", () => {
  it("records the day for the period it starts, stamped as its own setting (review of 12 Dec: not the income's)", () => {
    const at = new Date(2026, 11, 22, 10).toISOString();
    const patch = earlySalaryPatch(data(), "2026-12-22", at)!;
    expect(patch.salaryArrivals).toEqual([{ key: DEC, day: "2026-12-22" }]);
    expect(patch.settingsUpdatedAt?.earlySalary).toBe(at);
    expect(patch.settingsUpdatedAt?.income).toBeUndefined();
  });

  it("a second day replaces the first for that period; other periods' stay", () => {
    const d = data({ salaryArrivals: [{ key: asCycleKey("2026-11"), day: "2026-11-24" }, { key: DEC, day: "2026-12-21" }] });
    expect(earlySalaryPatch(d, "2026-12-23")!.salaryArrivals).toEqual([
      { key: asCycleKey("2026-11"), day: "2026-11-24" }, { key: DEC, day: "2026-12-23" },
    ]);
  });

  it("isn't offered for a day more than 14 days before payday, on payday, or after it", () => {
    expect(earlySalaryPatch(data(), "2026-12-12")).toBeNull();
    expect(earlySalaryPatch(data(), "2026-12-13")!.salaryArrivals).toEqual([{ key: DEC, day: "2026-12-13" }]);
    expect(earlySalaryPatch(data(), "2026-12-27")).toBeNull();
    expect(earlySalaryPatch(data(), "2026-12-05")).toBeNull();
  });

  it("follows the payday in force for the coming period", () => {
    const d = data({ paydayLog: [{ fromKey: PAYDAY_LOG_FROM_START, day: 27 }, { fromKey: DEC, day: 25 }] });
    expect(earlySalaryPatch(d, "2026-12-18")!.salaryArrivals).toEqual([{ key: DEC, day: "2026-12-18" }]);
    expect(earlySalaryPatch(d, "2026-12-25")).toBeNull();
  });

  it("the coming period's early salary is read back, and Not early takes it off", () => {
    const d = early("2026-12-22");
    expect(earlySalaryFor(d, NOW)).toEqual({ key: DEC, day: "2026-12-22" });
    expect(earlySalaryFor(data(), NOW)).toBeNull();
    const off = notEarlyPatch(d, DEC);
    expect(off.salaryArrivals).toEqual([]);
    expect(off.settingsUpdatedAt?.earlySalary).toBeTruthy();
  });

  it("after payday, the period it started is current, and it's still read back for an undo", () => {
    expect(earlySalaryFor(early("2026-12-22"), new Date(2026, 11, 28, 12))).toEqual({ key: DEC, day: "2026-12-22" });
    expect(earlySalaryFor(early("2026-12-22"), new Date(2027, 0, 2, 12))).toEqual({ key: DEC, day: "2026-12-22" });
    expect(earlySalaryFor(early("2026-12-22"), new Date(2027, 0, 5, 12))).toBeNull(); // past its first week
  });

  it("the owner's case (2026-12-14): payday moved from 27 to 26, salary on 15 Dec, 11 days early", () => {
    const d = data({ paydayLog: [{ fromKey: PAYDAY_LOG_FROM_START, day: 27 }, { fromKey: DEC, day: 26 }], cycleStartDay: 26 });
    const patch = earlySalaryPatch(d, "2026-12-15")!;
    expect(patch.salaryArrivals).toEqual([{ key: DEC, day: "2026-12-15" }]);
    const withIt = { ...d, ...patch } as LocalFinancials;
    expect(salaryDayFor(withIt, DEC)).toBe("2026-12-15");
    // The period before still opened on the 27th, and its salary is still credited then.
    expect(salaryDayFor(withIt, asCycleKey("2026-11"))).toBe("2026-11-27");
    expect(earlySalaryFor(withIt, new Date(2026, 11, 15, 12))).toEqual({ key: DEC, day: "2026-12-15" });
  });
});

describe("A2: storage and sync", () => {
  it("syncs as its own setting (review of 12 Dec: with the income, the two overwrote each other)", () => {
    expect(SETTING_FIELDS.earlySalary).toEqual(["salaryArrivals"]);
    expect(settingValue(early("2026-12-22"), "earlySalary")).toEqual({ salaryArrivals: [{ key: DEC, day: "2026-12-22" }] });
  });

  it("schema 14: a copy at 13 moves on (to 15, the currency list) with nothing of A2's changed", () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(19); // 9-N phase 1 took v15 (the currency list); plan D's v16 (the planned categories); the skipped month's v17 (PR 2 follow-up); the month-before payday's v18
    const v13 = { ...data(), schemaVersion: 13 };
    const out = migrateFinancials(v13);
    expect(out.schemaVersion).toBe(19); // 9-N phase 1 took v15 (the currency list); plan D's v16 (the planned categories); the skipped month's v17 (PR 2 follow-up); the month-before payday's v18
    expect(out.paydayLog).toEqual(v13.paydayLog);
    expect(out.salaryArrivals).toBeUndefined();
  });
});
