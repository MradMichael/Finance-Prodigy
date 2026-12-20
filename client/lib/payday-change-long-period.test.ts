// TODO 171, A, PR 2 follow-up (owner, 2026-12-14: "Match the plan", then "Build it"; docs/plans/payday-change-long-period.md).
// A new payday that has already passed this month: the current period runs on to the day before the new payday's first
// date after today, as one period. The payday log marks the month skipped with day 0 ("no period starts this month").
// When the new day is still ahead, nothing changes.
// Perturbations (each turns a test here red): writing no day-0 entry (the short period comes back); a day-0 month that
// still counts as a period in the lists; pendingPayday reporting the day-0 entry; the early salary keyed to the
// skipped month.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  DEFAULT_DATA, PAYDAY_LOG_FROM_START, CURRENT_SCHEMA_VERSION, migrateFinancials, paydayOf, changePaydayPatch,
  pendingPayday, isoLocalDay, salaryDayFor, earlySalaryPatch, unclosedCycles, type LocalFinancials,
} from "./localData";
import {
  asCycleKey, cycleBounds, cycleKeyForISO, currentCycleKey, cycleLabel, cycleProgress, periodBefore, periodAfter,
} from "./period";
import { reportPeriods } from "./monthlyReport";
import { computeDashboard, salaryCreditUSD } from "./computeDashboard";

const NOW = new Date(2026, 11, 12, 12, 0); // 12 December 2026, local noon: inside the period 27 Nov - 26 Dec
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });

const log27 = [{ fromKey: PAYDAY_LOG_FROM_START, day: 27 }];
function data(over: Partial<LocalFinancials> = {}): LocalFinancials {
  return { ...DEFAULT_DATA, income: 3200, cycleStartDay: 27, paydayLog: log27, transactions: [], ...over } as LocalFinancials;
}
const apply = (d: LocalFinancials, day: number, at = NOW): LocalFinancials => ({ ...d, ...changePaydayPatch(d, day, at) });
const k = (s: string) => asCycleKey(s);
const bounds = (d: LocalFinancials, key: string) => {
  const b = cycleBounds(k(key), paydayOf(d));
  return [isoLocalDay(b.start), isoLocalDay(new Date(b.end.getTime() - 1))];
};
const tx = (date: string, amount = 10) => ({
  id: `t-${date}`, date, amount, currency: "USD", bucket: "NEEDS", category: "Food", description: "x", createdAt: `${date}T10:00:00.000Z`,
});

describe("the plan's rule: a day already past this month stretches the current period", () => {
  it("27th to the 1st on 12 Dec: one period, 27 Nov to 31 Dec, then 1 Jan onward", () => {
    const after = apply(data(), 1);
    expect(after.paydayLog).toEqual([
      { fromKey: PAYDAY_LOG_FROM_START, day: 27 }, { fromKey: k("2026-12"), day: 0 }, { fromKey: k("2027-01"), day: 1 },
    ]);
    expect(bounds(after, "2026-11")).toEqual(["2026-11-27", "2026-12-31"]);
    expect(bounds(after, "2027-01")).toEqual(["2027-01-01", "2027-01-31"]);
    for (const day of ["2026-11-27", "2026-12-12", "2026-12-26", "2026-12-27", "2026-12-31"]) {
      expect(cycleKeyForISO(day, paydayOf(after))).toBe("2026-11");
    }
    expect(cycleKeyForISO("2027-01-01", paydayOf(after))).toBe("2027-01");
    expect(currentCycleKey(new Date(), paydayOf(after))).toBe("2026-11");
  });

  it("the longest case: 27th to the 12th on 12 Dec gives 27 Nov to 11 Jan", () => {
    const after = apply(data(), 12);
    expect(bounds(after, "2026-11")).toEqual(["2026-11-27", "2027-01-11"]);
    expect(bounds(after, "2027-01")).toEqual(["2027-01-12", "2027-02-11"]);
    expect(cycleKeyForISO("2027-01-05", paydayOf(after))).toBe("2026-11");
    expect(cycleKeyForISO("2027-01-12", paydayOf(after))).toBe("2027-01");
  });

  it("the period is named and measured as one: label, days into it, days in it", () => {
    const after = apply(data(), 1);
    expect(cycleLabel(k("2026-11"), paydayOf(after))).toBe("27 Nov – 31 Dec");
    expect(cycleLabel(k("2027-01"), paydayOf(after))).toBe("Jan 2027");
    expect(cycleProgress(new Date(2026, 11, 28, 12), paydayOf(after))).toEqual({ daysInto: 32, daysInCycle: 35 });
  });

  it("stepping through periods passes over the skipped month", () => {
    const p = paydayOf(apply(data(), 1));
    expect(periodBefore(k("2027-01"), p)).toBe("2026-11");
    expect(periodAfter(k("2026-11"), p)).toBe("2027-01");
    expect(periodBefore(k("2027-02"), p, 2)).toBe("2026-11");
    expect(periodBefore(k("2026-11"), p, 3)).toBe("2026-08");
    expect(periodBefore(k("2026-11"), 27)).toBe("2026-10"); // a plain day, as before
  });

  it("a change still waiting names the new day and when it starts, not the skipped month", () => {
    expect(pendingPayday(apply(data(), 1))).toEqual({ day: 1, from: "2027-01-01", was: 27 });
  });
});

describe("unchanged when the new day is still ahead", () => {
  it("27th to the 26th on 15 Dec: this period ends 25 Dec, the next starts 26 Dec, no skipped month", () => {
    const after = apply(data(), 26, new Date(2026, 11, 15, 12));
    expect(after.paydayLog).toEqual([{ fromKey: PAYDAY_LOG_FROM_START, day: 27 }, { fromKey: k("2026-12"), day: 26 }]);
    expect(bounds(after, "2026-11")).toEqual(["2026-11-27", "2026-12-25"]);
    expect(bounds(after, "2026-12")).toEqual(["2026-12-26", "2027-01-25"]);
  });

  it("27th to the 15th on 1 Dec: this period ends 14 Dec", () => {
    const after = apply(data(), 15, new Date(2026, 11, 1, 12));
    expect(after.paydayLog).toEqual([{ fromKey: PAYDAY_LOG_FROM_START, day: 27 }, { fromKey: k("2026-12"), day: 15 }]);
    expect(bounds(after, "2026-11")).toEqual(["2026-11-27", "2026-12-14"]);
  });
});

describe("changing again", () => {
  it("changing back the same day restores the log and every period exactly", () => {
    const back = apply(apply(data(), 1), 27);
    expect(back.paydayLog).toEqual(log27);
    expect(bounds(back, "2026-11")).toEqual(["2026-11-27", "2026-12-26"]);
    expect(bounds(back, "2026-12")).toEqual(["2026-12-27", "2027-01-26"]);
  });

  it("a second change replaces the waiting one, day-0 entry included", () => {
    expect(apply(apply(data(), 1), 5).paydayLog).toEqual([
      { fromKey: PAYDAY_LOG_FROM_START, day: 27 }, { fromKey: k("2026-12"), day: 0 }, { fromKey: k("2027-01"), day: 5 },
    ]);
    expect(apply(apply(data(), 1), 15).paydayLog).toEqual([{ fromKey: PAYDAY_LOG_FROM_START, day: 27 }, { fromKey: k("2026-12"), day: 15 }]);
  });
});

describe("the skipped month never shows as a period", () => {
  const LATER = new Date(2027, 1, 10, 12); // 10 Feb 2027, in the period from 1 Feb
  const longPeriod = () => apply(data({
    transactions: [tx("2026-10-05"), tx("2026-12-29"), tx("2027-01-15"), tx("2027-02-03")] as LocalFinancials["transactions"],
  }), 1);

  it("the monthly report's periods", () => {
    expect(reportPeriods(longPeriod(), LATER)).toEqual(["2027-02", "2027-01", "2026-11", "2026-10", "2026-09"]);
  });

  it("the periods waiting to be closed", () => {
    const d = { ...longPeriod(), periodCloses: [{ cycleKey: k("2026-08"), rangeStart: "2026-08-27", rangeEnd: "2026-09-26" }] } as unknown as LocalFinancials;
    expect(unclosedCycles(d, LATER).rows.map((r) => r.cycleKey)).not.toContain("2026-12");
  });

  it("the six-period chart on the dashboard", () => {
    vi.setSystemTime(LATER);
    const keys = computeDashboard(longPeriod()).sixMonthTrend.map((r) => r.ymKey);
    expect(keys).toEqual([202608, 202609, 202610, 202611, 202701, 202702]);
  });
});

describe("the early salary in the long period", () => {
  const withBalance = (d: LocalFinancials) => ({
    ...d, salaryIntoBalanceId: "b1",
    trackedBalances: [{ id: "b1", name: "Bank", currency: "USD", startingBalance: 0, startingDate: "2026-11-30" }],
  }) as unknown as LocalFinancials;

  it("a salary 12 days before 1 Jan belongs to the period from 1 Jan, not the skipped month", () => {
    const after = apply(data(), 1);
    const patch = earlySalaryPatch(after, "2026-12-20");
    expect(patch?.salaryArrivals).toEqual([{ key: "2027-01", day: "2026-12-20" }]);
    expect(salaryDayFor({ ...after, ...patch }, k("2027-01"))).toBe("2026-12-20");
  });

  it("the balance it's paid into gets it once", () => {
    const after = withBalance(apply(data(), 1));
    const d = { ...after, ...earlySalaryPatch(after, "2026-12-20") } as LocalFinancials;
    expect(salaryCreditUSD(d.trackedBalances[0], d, "2026-12-19")).toBe(0);
    expect(salaryCreditUSD(d.trackedBalances[0], d, "2026-12-20")).toBe(3200);
    expect(salaryCreditUSD(d.trackedBalances[0], d, "2027-01-31")).toBe(3200);
  });
});

describe("schema 17: the day-0 entry is new in a stored setting", () => {
  it("is 18 (the month-before payday took 18 after it)", () => expect(CURRENT_SCHEMA_VERSION).toBe(18));
  it("a schema-16 copy moves nothing and is stamped the current version", () => {
    const old = { ...data(), schemaVersion: 16 } as LocalFinancials;
    const out = migrateFinancials(old);
    expect(out.schemaVersion).toBe(18);
    expect(out.paydayLog).toEqual(log27);
  });
});
