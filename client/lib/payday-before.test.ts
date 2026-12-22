// A cycle can start in the month before its own (owner, 2026-12-20: "Plan storage change", then "Fix 4, then storage";
// docs/plans/payday-month-before.md, PR A). A payday log entry with `before` starts its cycles on `day` of the month
// before their key, so moving from the 1st to the 26th needs no long cycle. PR A only reads it; nothing writes it yet.
// Perturbations (each turns a test here red): starting a flagged key in its own month; letting a date on the new start
// stay in the old cycle; treating a flagged month as a calendar month; not clamping a 31st in February; a migration that
// leaves the version at 17.
import { describe, it, expect } from "vitest";
import {
  asCycleKey, cycleBounds, cycleKeyForISO, currentCycleKey, cycleLabel, periodBefore, periodAfter, type PaydayEntry,
} from "./period";
import { CURRENT_SCHEMA_VERSION, DEFAULT_DATA, migrateIfOlder, isFromNewerVersion, isoLocalDay, type LocalFinancials } from "./localData";

const k = (s: string) => asCycleKey(s);
const range = (key: string, log: readonly PaydayEntry[]) => {
  const b = cycleBounds(k(key), log);
  return [isoLocalDay(b.start), isoLocalDay(new Date(b.end.getTime() - 1))];
};

describe("From this cycle, the 1st to the 26th on 19 Dec: {2026-12, 26, before}", () => {
  const log: PaydayEntry[] = [{ fromKey: k("1970-01"), day: 1 }, { fromKey: k("2026-12"), day: 26, before: true }];

  it("November ends 25 Nov; this cycle runs 26 Nov - 25 Dec; the next starts 26 Dec", () => {
    expect(range("2026-10", log)).toEqual(["2026-10-01", "2026-10-31"]);
    expect(range("2026-11", log)).toEqual(["2026-11-01", "2026-11-25"]);
    expect(range("2026-12", log)).toEqual(["2026-11-26", "2026-12-25"]);
    expect(range("2027-01", log)).toEqual(["2026-12-26", "2027-01-25"]);
  });

  it("each day belongs to the cycle whose dates hold it", () => {
    expect(cycleKeyForISO("2026-11-25", log)).toBe("2026-11");
    expect(cycleKeyForISO("2026-11-26", log)).toBe("2026-12");
    expect(cycleKeyForISO("2026-12-25", log)).toBe("2026-12");
    expect(cycleKeyForISO("2026-12-26", log)).toBe("2027-01");
    expect(cycleKeyForISO("2026-10-15", log)).toBe("2026-10");
    expect(currentCycleKey(new Date(2026, 11, 19, 12), log)).toBe("2026-12");
    expect(currentCycleKey(new Date(2026, 10, 27, 0, 30), log)).toBe("2026-12");
  });

  it("labels name the real dates; October stays a calendar month", () => {
    expect(cycleLabel(k("2026-10"), log)).toBe("Oct 2026");
    expect(cycleLabel(k("2026-11"), log)).toBe("1 Nov – 25 Nov");
    expect(cycleLabel(k("2026-12"), log)).toBe("26 Nov – 25 Dec");
  });

  it("the period before and after step one key", () => {
    expect(periodBefore(k("2026-12"), log)).toBe("2026-11");
    expect(periodAfter(k("2026-12"), log)).toBe("2027-01");
  });
});

describe("Move payday, the 1st to the 26th on 19 Dec: {2027-01, 26, before}", () => {
  const log: PaydayEntry[] = [{ fromKey: k("1970-01"), day: 1 }, { fromKey: k("2027-01"), day: 26, before: true }];

  it("this cycle runs 1 Dec - 25 Dec, not 1 Dec - 25 Jan", () => {
    expect(range("2026-12", log)).toEqual(["2026-12-01", "2026-12-25"]);
    expect(range("2027-01", log)).toEqual(["2026-12-26", "2027-01-25"]);
    expect(cycleLabel(k("2026-11"), log)).toBe("Nov 2026");
    expect(currentCycleKey(new Date(2026, 11, 19, 12), log)).toBe("2026-12");
    expect(cycleKeyForISO("2026-12-26", log)).toBe("2027-01");
  });
});

describe("edges", () => {
  it("a flagged 31st starts on the last day of a short month before", () => {
    const log: PaydayEntry[] = [{ fromKey: k("1970-01"), day: 1 }, { fromKey: k("2027-03"), day: 31, before: true }];
    expect(range("2027-03", log)).toEqual(["2027-02-28", "2027-03-30"]);
    expect(range("2027-02", log)).toEqual(["2027-02-01", "2027-02-27"]);
  });

  it("back from a flagged day to a plain one: the cycle between runs to the day before", () => {
    const log: PaydayEntry[] = [{ fromKey: k("1970-01"), day: 1 }, { fromKey: k("2026-12"), day: 26, before: true }, { fromKey: k("2027-03"), day: 5 }];
    expect(range("2027-02", log)).toEqual(["2027-01-26", "2027-03-04"]);
    expect(range("2027-03", log)).toEqual(["2027-03-05", "2027-04-04"]);
    expect(cycleKeyForISO("2027-03-01", log)).toBe("2027-02");
  });

  it("a log of one flagged entry from the start", () => {
    const log: PaydayEntry[] = [{ fromKey: k("1970-01"), day: 26, before: true }];
    expect(range("2026-12", log)).toEqual(["2026-11-26", "2026-12-25"]);
    expect(cycleKeyForISO("2026-12-26", log)).toBe("2027-01");
  });
});

describe("schema 18", () => {
  it("the version is 18; a copy at 17 moves up with its payday log as it was", () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(19);
    const log = [{ fromKey: k("1970-01"), day: 26 }];
    const old = { ...DEFAULT_DATA, schemaVersion: 17, paydayLog: log } as LocalFinancials;
    const after = migrateIfOlder(old) as LocalFinancials;
    expect(after.schemaVersion).toBe(19);
    expect(after.paydayLog).toEqual(log);
  });

  it("a copy at 19 isn't from a newer version; one at 20 is, so an older build stops", () => {
    expect(isFromNewerVersion({ schemaVersion: 19 })).toBe(false);
    expect(isFromNewerVersion({ schemaVersion: 20 })).toBe(true);
  });
});
