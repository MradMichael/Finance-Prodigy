import { describe, it, expect } from "vitest";
import { noSpendDays } from "./noSpendDays";
import type { DayRow } from "./dailySpend";

// A day of Day by day: `t` is its total; null for a day before the first entry (no 7-day average).
const day = (iso: string, t: number | null, future = false): DayRow =>
  ({ iso, dayToDay: t ?? 0, planned: 0, total: t ?? 0, average7: future || t === null ? null : 1, cumulative: null, pace: null, future, plannedItems: [], entries: [] });

describe("noSpendDays", () => {
  it("counts the days over with nothing spent; today and days to come don't count", () => {
    const days = [day("2026-11-01", 30), day("2026-11-02", 0), day("2026-11-03", 0), day("2026-11-04", 0), day("2026-11-05", 0, true)];
    expect(noSpendDays(days, "2026-11-04")).toEqual({ count: 2, of: 3, run: 2, longest: 2 });
  });
  it("a day with only a change-back is a no-spend day", () => {
    expect(noSpendDays([day("2026-11-01", -5), day("2026-11-02", 10)], "2026-11-03").count).toBe(1);
  });
  it("days before the first entry don't count", () => {
    expect(noSpendDays([day("2026-11-01", null), day("2026-11-02", null), day("2026-11-03", 10), day("2026-11-04", 0)], "2026-11-05")).toEqual({ count: 1, of: 2, run: 1, longest: 1 });
  });
  it("the run ends yesterday; the longest run is anywhere", () => {
    const days = [day("2026-11-01", 0), day("2026-11-02", 0), day("2026-11-03", 0), day("2026-11-04", 9), day("2026-11-05", 0)];
    expect(noSpendDays(days, "2026-11-06")).toEqual({ count: 4, of: 5, run: 1, longest: 3 });
    expect(noSpendDays([...days.slice(0, 4), day("2026-11-05", 4)], "2026-11-06").run).toBe(0);
  });
  it("a period that's over counts every day", () => {
    expect(noSpendDays([day("2026-10-30", 0), day("2026-10-31", 0)], "2026-11-10")).toEqual({ count: 2, of: 2, run: 2, longest: 2 });
  });
});
