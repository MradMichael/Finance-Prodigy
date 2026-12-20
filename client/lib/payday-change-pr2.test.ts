// TODO 171, A, PR 2 (owner, 2026-12-11; built on the reading the owner chose on 2026-12-12): changing the payday
// applies from the next period, and past periods keep their dates. A change adds an entry to the payday log (PR 1):
// the new day, from the first period that hasn't started under it yet. Only the period before that entry gets
// shorter or longer. An account with no log gets two entries on its first change: the day it had, from 1970-01, and
// the new day. A second change before the first applies replaces it; changing back removes it.
// Closes read their own stored dates, so a period that ended early or late under a change keeps its real end.
// Perturbations (each turns a test here red): writing only the new entry; applying the new day from the current
// period; keeping an earlier pending entry beside a new one; deriving a close's end from its key and day.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  DEFAULT_DATA, PAYDAY_LOG_FROM_START, paydayOf, cycleStartDayOf, changePaydayPatch, pendingPayday, closeEndInstant,
  isoLocalDay, type LocalFinancials, type PeriodClose,
} from "./localData";
import { asCycleKey, cycleBounds, cycleKeyForISO, currentCycleKey, cycleKeyMinus, paydayToday, rangeLabelLong, closeLabelLong, type CycleKey } from "./period";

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

// Fourteen months of periods before this one, and every day in them.
const PAST: CycleKey[] = Array.from({ length: 14 }, (_, i) => cycleKeyMinus(k("2026-11"), i + 1));
function everyPastDay(d: LocalFinancials): string[] {
  const p = paydayOf(d);
  const out: string[] = [];
  for (let t = new Date(2025, 8, 27); t < new Date(2026, 10, 27); t = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1)) {
    out.push(`${isoLocalDay(t)}=${cycleKeyForISO(isoLocalDay(t), p)}`);
  }
  return out;
}

describe("PR 2: a new payday applies from the next period", () => {
  it("a later day applies from next month's period: this period ends early, on the day before it", () => {
    const after = apply(data(), 15, new Date(2026, 11, 1, 12)); // 1 Dec: the 15th of December is still ahead
    expect(after.paydayLog).toEqual([{ fromKey: PAYDAY_LOG_FROM_START, day: 27 }, { fromKey: k("2026-12"), day: 15 }]);
    expect(bounds(after, "2026-11")).toEqual(["2026-11-27", "2026-12-14"]);
    expect(bounds(after, "2026-12")).toEqual(["2026-12-15", "2027-01-14"]);
  });

  // PR 2 follow-up (owner, 2026-12-14: "Match the plan"): this period runs on to the new payday; no short period between.
  it("a day already past this month applies from the period after: this one runs on to it, December starts none", () => {
    const after = apply(data(), 1); // 12 Dec: the 1st of December has passed, so the 1st of January
    expect(after.paydayLog).toEqual([{ fromKey: PAYDAY_LOG_FROM_START, day: 27 }, { fromKey: k("2026-12"), day: 0 }, { fromKey: k("2027-01"), day: 1 }]);
    expect(bounds(after, "2026-11")).toEqual(["2026-11-27", "2026-12-31"]);
    expect(bounds(after, "2027-01")).toEqual(["2027-01-01", "2027-01-31"]);
  });

  it("today stays in the period it was in, so nothing already logged this period moves", () => {
    for (const day of [1, 5, 12, 13, 15, 26, 28]) {
      expect(currentCycleKey(new Date(), paydayOf(apply(data(), day)))).toBe("2026-11");
      expect(bounds(apply(data(), day), "2026-11")[0]).toBe("2026-11-27");
    }
  });

  it("today's own day is never the new start: a change on the 12th to the 12th starts next month, and this period runs on to it", () => {
    const after = apply(data(), 12);
    expect(after.paydayLog).toEqual([...log27, { fromKey: k("2026-12"), day: 0 }, { fromKey: k("2027-01"), day: 12 }]);
    expect(bounds(after, "2026-11")).toEqual(["2026-11-27", "2027-01-11"]);
  });

  it("the owner's key check: every past period's dates and every past day's period are unchanged", () => {
    const before = data();
    for (const day of [1, 15, 28]) {
      const after = apply(before, day);
      for (const key of PAST) expect(bounds(after, key)).toEqual(bounds(before, key));
      expect(everyPastDay(after)).toEqual(everyPastDay(before));
    }
  });

  it("an account with no log gets two entries on its first change: the day it had, from 1970, and the new day", () => {
    const noLog = data({ paydayLog: undefined });
    const after = apply(noLog, 15, new Date(2026, 11, 1, 12));
    expect(after.paydayLog).toEqual([{ fromKey: PAYDAY_LOG_FROM_START, day: 27 }, { fromKey: k("2026-12"), day: 15 }]);
    for (const key of PAST) expect(bounds(after, key)).toEqual(bounds(noLog, key));
    expect(everyPastDay(after)).toEqual(everyPastDay(noLog));
  });

  // Owner, 2026-12-19 ("Apply at once"): with nothing logged before this period, a new account's payday applies at once.
  it("a new account (no log, nothing logged) gets the new payday at once: the period in force starts on it last month", () => {
    const fresh = { ...DEFAULT_DATA, transactions: [] } as LocalFinancials;
    const after = apply(fresh, 27); // 12 Dec: the 27th is still ahead this month, so this period starts 27 Nov
    expect(after.paydayLog).toEqual([{ fromKey: PAYDAY_LOG_FROM_START, day: 1 }, { fromKey: k("2026-11"), day: 27 }]);
    expect(bounds(after, "2026-11")).toEqual(["2026-11-27", "2026-12-26"]);
    expect(bounds(after, "2026-12")).toEqual(["2026-12-27", "2027-01-26"]);
  });

  it("a new account with an entry before this period keeps calendar months until the change applies", () => {
    const fresh = { ...DEFAULT_DATA, transactions: [{ id: "old", amount: 10, currency: "USD", bucket: "WANTS", description: "old", date: "2026-11-20", paymentMethod: "cash" }] } as LocalFinancials;
    // 12 Dec, in December's calendar month. Since the month-before payday (2026-12-20, PR B), January's period starts
    // on 27 Dec, so December ends on the 26th, not on 26 Jan.
    const after = apply(fresh, 27);
    expect(after.paydayLog).toEqual([{ fromKey: PAYDAY_LOG_FROM_START, day: 1 }, { fromKey: k("2027-01"), day: 27, before: true }]);
    expect(bounds(after, "2026-11")).toEqual(["2026-11-01", "2026-11-30"]);
    expect(bounds(after, "2026-12")).toEqual(["2026-12-01", "2026-12-26"]);
    expect(bounds(after, "2027-01")).toEqual(["2026-12-27", "2027-01-26"]);
  });

  it("a second change before the first applies replaces it, and earlier changes stay", () => {
    const earlier = data({ paydayLog: [...log27, { fromKey: k("2026-03"), day: 25 }, { fromKey: k("2026-06"), day: 27 }] });
    const once = apply(earlier, 15, new Date(2026, 11, 1, 12));
    const twice = apply(once, 20, new Date(2026, 11, 2, 12));
    expect(twice.paydayLog).toEqual([...log27, { fromKey: k("2026-03"), day: 25 }, { fromKey: k("2026-06"), day: 27 }, { fromKey: k("2026-12"), day: 20 }]);
  });

  it("changing back to the day in force removes the pending change", () => {
    const once = apply(data(), 1);
    const back = apply(once, 27);
    expect(back.paydayLog).toEqual(log27);
    expect(pendingPayday(back)).toBeNull();
  });

  it("the setting holds the day chosen; the day in force stays until the change applies", () => {
    const after = apply(data(), 1);
    expect(cycleStartDayOf(after)).toBe(1);
    expect(paydayToday(paydayOf(after))).toBe(27);
    expect(paydayToday(paydayOf(after), new Date(2027, 0, 2))).toBe(1);
  });

  it("stamps the payday setting and the change, for sync and the Overview note", () => {
    const at = new Date(2026, 11, 12, 15);
    const patch = changePaydayPatch(data(), 1, at);
    expect(patch.settingsUpdatedAt?.payday).toBe(at.toISOString());
    expect(patch.cycleStartDayChangedAt).toBe(at.toISOString());
  });

  it("pendingPayday names the change waiting to apply: the day and the date it starts", () => {
    expect(pendingPayday(data())).toBeNull();
    expect(pendingPayday(apply(data(), 1))).toEqual({ day: 1, from: "2027-01-01", was: 27 });
    // Once it has applied, it isn't pending.
    expect(pendingPayday(apply(data(), 1), new Date(2027, 0, 2))).toBeNull();
  });
});

describe("PR 2: closes keep their own dates", () => {
  // A close of the short period 27 Dec - 31 Dec, made under the 27th, before payday moved to the 1st.
  const close = {
    cycleKey: "2026-12", rangeStart: "2026-12-27", rangeEnd: "2026-12-31", startDayAtClose: 27,
    closedAt: new Date(2027, 0, 1, 10).toISOString(), accounts: [],
  } as unknown as PeriodClose;

  it("its end instant is the last moment of its stored last day, not one read again from its key", () => {
    expect(new Date(closeEndInstant(close)).getTime()).toBe(new Date(2027, 0, 1).getTime() - 1);
  });

  it("for a period with no change, it's the same instant the close always used", () => {
    const plain = { ...close, cycleKey: "2026-10", rangeStart: "2026-10-27", rangeEnd: "2026-11-26" } as unknown as PeriodClose;
    expect(new Date(closeEndInstant(plain)).getTime()).toBe(new Date(2026, 10, 27).getTime() - 1);
  });

  it("is named by its stored dates", () => {
    expect(rangeLabelLong("2026-12-27", "2026-12-31")).toBe("27 Dec – 31 Dec 2026");
    expect(rangeLabelLong("2026-12-27", "2027-01-26")).toBe("27 Dec 2026 – 26 Jan 2027");
    expect(rangeLabelLong("2026-11-01", "2026-11-30")).toBe("Nov 2026");
    expect(closeLabelLong(close)).toBe("27 Dec – 31 Dec 2026");
  });

  it("a record whose range isn't plain days is read from its key and day, as before, and doesn't throw", () => {
    const odd = { ...close, cycleKey: "2026-10", rangeStart: "2026-10-27T00:00:00.000Z", rangeEnd: "2026-11-27T00:00:00.000Z" } as unknown as PeriodClose;
    expect(closeLabelLong(odd)).toBe("27 Oct – 26 Nov 2026");
    expect(new Date(closeEndInstant(odd)).getTime()).toBe(new Date(2026, 10, 27).getTime() - 1);
  });
});
