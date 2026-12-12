// Review of 12 Dec, two bugs in A2 (TODO 171, A, PR 3):
// (a) salaryCreditUSD stopped at the first period whose salary day was past `throughDay`. A payday change can leave a
//     short period, and then the next period's early salary can come before that short period's own payday: it was
//     never reached, so a balance (or a close's expected figure) missed it until that payday.
// (b) The early salary was merged and stamped as part of the income setting, so a device recording it and another
//     changing the income overwrote each other: the later of the two kept its whole group. It is its own setting now
//     ("earlySalary"), merged and stamped alone.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("./auth", () => ({ getRecoveryTokenForSync: vi.fn(async () => undefined), getSession: () => null }));
import {
  DEFAULT_DATA, PAYDAY_LOG_FROM_START, SETTING_KEYS, earlySalaryPatch, notEarlyPatch,
  type LocalFinancials, type TrackedBalance,
} from "./localData";
import { salaryCreditUSD } from "./computeDashboard";
import { asCycleKey } from "./period";
import { SETTING_FIELDS } from "./syncSeen";
import { mergeFinancials } from "./syncMerge";
import { clashSentence } from "./syncService";
import { seenOf } from "./syncSeen";

const NOW = new Date(2026, 11, 24, 12, 0);
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });

const visa: TrackedBalance = {
  id: "tb-visa", name: "Visa •••• 4821", paymentMethod: "card", cardId: "c1", startingBalance: 500,
  startingDate: "2027-01-10", startingAt: new Date(2027, 0, 10, 9).toISOString(), currency: "USD",
};
function data(over: Partial<LocalFinancials> = {}): LocalFinancials {
  return {
    ...DEFAULT_DATA, income: 3200, cycleStartDay: 27, paydayLog: [{ fromKey: PAYDAY_LOG_FROM_START, day: 27 }],
    trackedBalances: [visa], salaryIntoBalanceId: "tb-visa", transactions: [], ...over,
  } as LocalFinancials;
}

describe("(a) an early salary after a short period", () => {
  // Payday the 28th, then the 1st from February: January's period runs 28 Jan - 31 Jan (4 days). February's salary came
  // on 26 Jan, 6 days before 1 Feb, so it counts from 26 Jan, before January's own payday.
  const shortJanuary = () => data({
    cycleStartDay: 1,
    paydayLog: [{ fromKey: PAYDAY_LOG_FROM_START, day: 28 }, { fromKey: asCycleKey("2027-02"), day: 1 }],
    salaryArrivals: [{ key: asCycleKey("2027-02"), day: "2027-01-26" }],
  });

  it("is credited the day it came, though the short period's payday is still ahead", () => {
    expect(salaryCreditUSD(visa, shortJanuary(), "2027-01-25")).toBe(0);
    expect(salaryCreditUSD(visa, shortJanuary(), "2027-01-26")).toBe(3200);
    expect(salaryCreditUSD(visa, shortJanuary(), "2027-01-27")).toBe(3200);
  });

  it("the short period's own salary still comes on its payday, and February's isn't counted again on 1 Feb", () => {
    expect(salaryCreditUSD(visa, shortJanuary(), "2027-01-28")).toBe(3200 * 2);
    expect(salaryCreditUSD(visa, shortJanuary(), "2027-02-01")).toBe(3200 * 2);
    expect(salaryCreditUSD(visa, shortJanuary(), "2027-03-01")).toBe(3200 * 3);
  });
});

describe("(b) the early salary is its own setting", () => {
  const AT1 = "2026-12-22T08:00:00.000Z", AT2 = "2026-12-22T09:00:00.000Z";
  const synced = data({ settingsUpdatedAt: { income: "2026-12-01T08:00:00.000Z" } });
  const DEC = asCycleKey("2026-12");

  it("is merged and stamped apart from the income", () => {
    expect(SETTING_KEYS).toContain("earlySalary");
    expect(SETTING_FIELDS.earlySalary).toEqual(["salaryArrivals"]);
    expect(SETTING_FIELDS.income).not.toContain("salaryArrivals");
    const patch = earlySalaryPatch(synced, "2026-12-22", AT1)!;
    expect(patch.settingsUpdatedAt).toEqual({ income: "2026-12-01T08:00:00.000Z", earlySalary: AT1 });
    expect(notEarlyPatch({ ...synced, ...patch }, DEC, AT2).settingsUpdatedAt).toEqual({ income: "2026-12-01T08:00:00.000Z", earlySalary: AT2 });
  });

  it("an early salary recorded here and a new income on the other device both survive, whichever came later", () => {
    const here = { ...synced, ...earlySalaryPatch(synced, "2026-12-22", AT2)! };
    const there = { ...synced, income: 3400, settingsUpdatedAt: { income: AT1 } } as LocalFinancials;
    for (const [local, server] of [[here, there], [there, here]]) {
      const out = mergeFinancials(local, server, NOW, seenOf(synced)).data;
      expect(out.income).toBe(3400);
      expect(out.salaryArrivals).toEqual([{ key: DEC, day: "2026-12-22" }]);
    }
  });

  it("the same with the times the other way round", () => {
    const here = { ...synced, ...earlySalaryPatch(synced, "2026-12-22", AT1)! };
    const there = { ...synced, income: 3400, settingsUpdatedAt: { income: AT2 } } as LocalFinancials;
    for (const [local, server] of [[here, there], [there, here]]) {
      const out = mergeFinancials(local, server, NOW, seenOf(synced)).data;
      expect(out.income).toBe(3400);
      expect(out.salaryArrivals).toEqual([{ key: DEC, day: "2026-12-22" }]);
    }
  });

  it("two devices that both changed it: the later change is kept", () => {
    const a = { ...synced, ...earlySalaryPatch(synced, "2026-12-21", AT1)! };
    const b = { ...synced, ...earlySalaryPatch(synced, "2026-12-23", AT2)! };
    for (const [local, server] of [[a, b], [b, a]]) {
      expect(mergeFinancials(local, server, NOW, seenOf(synced)).data.salaryArrivals).toEqual([{ key: DEC, day: "2026-12-23" }]);
    }
  });

  it("says so, by the days (wording drafted for the owner's word)", () => {
    const a = { ...synced, ...earlySalaryPatch(synced, "2026-12-21", AT1)! };
    const b = { ...synced, ...earlySalaryPatch(synced, "2026-12-23", AT2)! };
    const clash = mergeFinancials(a, b, NOW, seenOf(synced)).clashes.find((c) => c.kind === "setting");
    expect(clash && clashSentence(clash)).toBe(
      "Both devices changed your early salary. Kept 23/12/2026. The other change, 21/12/2026, wasn't kept.",
    );
    const off = { ...synced, ...earlySalaryPatch(synced, "2026-12-21", AT1)!, settingsUpdatedAt: { earlySalary: AT1 } };
    const undone = { ...off, salaryArrivals: [], settingsUpdatedAt: { earlySalary: AT2 } } as LocalFinancials;
    const other = { ...synced, ...earlySalaryPatch(synced, "2026-12-22", AT1)! };
    const c2 = mergeFinancials(other, undone, NOW, seenOf(synced)).clashes.find((c) => c.kind === "setting");
    expect(c2 && clashSentence(c2)).toBe(
      "Both devices changed your early salary. Kept no early salary. The other change, 22/12/2026, wasn't kept.",
    );
  });
});
