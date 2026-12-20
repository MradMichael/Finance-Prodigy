// "My salary came early" in Setup (owner, 2026-12-20: "Fix 4, then storage"; docs/plans/payday-gaps.md, fix 4). The days
// Setup offers: from 14 days before the next payday to today, while that payday is 1 to 14 days away.
// Perturbations (each turns a test here red): offering it 15 or more days before payday; offering it on payday itself;
// letting the picker reach after today.
import { it, expect, vi, afterEach } from "vitest";
import { DEFAULT_DATA, PAYDAY_LOG_FROM_START, earlySalaryRange, type LocalFinancials } from "./localData";
import { asCycleKey } from "./period";

afterEach(() => { vi.useRealTimers(); });
const at = (d: Date) => { vi.useFakeTimers({ now: d, toFake: ["Date"] }); return d; };
const data = (over: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 2000, cycleStartDay: 26, paydayLog: [{ fromKey: PAYDAY_LOG_FROM_START, day: 26 }], transactions: [], ...over }) as LocalFinancials;

it("15 Dec, payday the 26th: from 12 Dec to today, for the cycle from 26 Dec", () => {
  const now = at(new Date(2026, 11, 15, 12));
  expect(earlySalaryRange(data(), now)).toEqual({ key: asCycleKey("2026-12"), payday: "2026-12-26", min: "2026-12-12", max: "2026-12-15" });
});

it("the day before payday is still on offer", () => {
  const now = at(new Date(2026, 11, 25, 12));
  expect(earlySalaryRange(data(), now)?.max).toBe("2026-12-25");
});

it("not offered 15 days before payday, or on payday itself", () => {
  expect(earlySalaryRange(data(), at(new Date(2026, 11, 11, 12)))).toBeNull();
  expect(earlySalaryRange(data(), at(new Date(2026, 11, 26, 12)))).toBeNull();
});
