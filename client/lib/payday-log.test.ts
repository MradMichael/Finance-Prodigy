// TODO 171, A, PR 1 (owner, 2026-12-11): the payday becomes a log, each entry applying from a period on, so a change
// (PR 2) moves no past period. Today one number, cycleStartDay, slices every period past and present, and changing it
// re-slices them all (2.4.102).
// The owner's key check: the migration's first entry applies from the start of the data (from 1970-01, before any data
// the app can hold), so nothing re-slices. On an account with fourteen months of history at a 27th payday, every past
// period's start and end, and the whole dashboard (rollover, savings streak, income per period, totals), are identical
// before and after the migration. Periods before the log's first entry read the default day, 1: so a first entry dated
// from today would re-slice every past period, and this test goes red (the owner's perturbation).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { DEFAULT_DATA, migrateFinancials, paydayOf, CURRENT_SCHEMA_VERSION, PAYDAY_LOG_FROM_START, type LocalFinancials, type StoredTransaction } from "./localData";
import { computeDashboard } from "./computeDashboard";
import { cycleBounds, cycleKeyForISO, isInCycle, transactionsInCycle, cycleProgress, cycleKeyMinus, asCycleKey, type CycleKey } from "./period";
import { SETTING_FIELDS } from "./syncSeen";

const NOW = new Date(2026, 11, 11, 12, 0); // 11 December 2026, local noon: the period that began 27 November
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });

let n = 0;
const tx = (date: string, amount: number, bucket: StoredTransaction["bucket"], description = "x"): StoredTransaction => ({
  id: `t${++n}`, amount, currency: "USD", bucket, description, date, paymentMethod: "cash",
  createdAt: `${date}T09:00:00.000Z`, updatedAt: `${date}T09:00:00.000Z`,
} as StoredTransaction);

/** Fourteen months at a 27th payday: entries on the 1st, 26th, 27th and 28th (the boundary days), a salary each month near
 *  the payday, savings a quarter of income (so a streak forms), and the period-keyed histories. Schema 12: no log yet. */
function history(): LocalFinancials {
  const transactions: StoredTransaction[] = [];
  const incomeHistory: { ym: CycleKey; value: number }[] = [];
  const budgetRuleHistory: { ym: CycleKey; needs: number; wants: number; savings: number }[] = [];
  for (let i = 0; i < 15; i++) {
    const d = new Date(2025, 9 + i, 1); // October 2025 to December 2026
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    if (`${ym}-01` > "2026-12-11") break;
    transactions.push(
      tx(`${ym}-01`, 40 + i, "NEEDS", "Groceries"),
      tx(`${ym}-26`, 25 + i, "WANTS", "Dinner"),
      tx(`${ym}-27`, 300, "SAVINGS", "To savings"),
      tx(`${ym}-28`, 60 + i, "NEEDS", "Fuel"),
      tx(`${ym}-25`, 100 + 5 * i, "INCOME", "Salary top-up"),
    );
    incomeHistory.push({ ym: asCycleKey(ym), value: 900 + 10 * i });
    if (i % 4 === 0) budgetRuleHistory.push({ ym: asCycleKey(ym), needs: 50, wants: 30, savings: 20 });
  }
  return {
    ...DEFAULT_DATA, schemaVersion: 12, income: 1700, cycleStartDay: 27,
    transactions: transactions.filter((t) => t.date <= "2026-12-11"), incomeHistory, budgetRuleHistory,
  } as unknown as LocalFinancials;
}
const keys = (from: string, count: number) => Array.from({ length: count }, (_, i) => cycleKeyMinus(asCycleKey(from), -i));

describe("the migration (schema 12 to 13)", () => {
  it("writes one entry, applying from the start of the data, with the payday as it is", () => {
    const after = migrateFinancials(history());
    expect(after.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(CURRENT_SCHEMA_VERSION).toBe(18); // A2 took 14 after this migration; it moves nothing; the currency list's v15 (9-N phase 1); plan D's v16 (the planned categories); the skipped month's v17 (PR 2 follow-up); the month-before payday's v18
    expect(after.paydayLog).toEqual([{ fromKey: PAYDAY_LOG_FROM_START, day: 27 }]);
    expect(PAYDAY_LOG_FROM_START).toBe("1970-01");
  });
  it("a copy with no payday set: the default day, 1", () => {
    const d = history(); delete (d as { cycleStartDay?: number }).cycleStartDay;
    expect(migrateFinancials(d).paydayLog).toEqual([{ fromKey: "1970-01", day: 1 }]);
  });
  it("changes nothing else stored", () => {
    const before = history();
    const { paydayLog, schemaVersion, currencies: _c, rates: _r, ...rest } = migrateFinancials(before) as LocalFinancials & { paydayLog?: unknown }; // 9-N phase 1's v15 adds only these two
    const { schemaVersion: _v, currencies: _bc, rates: _br, ...restBefore } = before as LocalFinancials;
    expect(paydayLog).toBeDefined();
    expect(schemaVersion).toBe(18); // through v13, then A2's v14 (nothing moved); the currency list's v15 (9-N phase 1); plan D's v16 (the planned categories); the skipped month's v17 (PR 2 follow-up); the month-before payday's v18
    expect(rest).toEqual(restBefore);
  });
});

describe("the owner's key check: nothing re-slices", () => {
  it("every past period's start and end is the same, before and after", () => {
    const before = history(), after = migrateFinancials(history());
    for (const k of keys("2025-08", 20)) {
      expect(cycleBounds(k, paydayOf(after)), k).toEqual(cycleBounds(k, paydayOf(before)));
      expect(cycleBounds(k, paydayOf(after)).start.getDate(), k).toBe(27);
    }
  });
  it("every entry is in the same period, before and after", () => {
    const before = history(), after = migrateFinancials(history());
    for (const t of before.transactions) expect(cycleKeyForISO(t.date, paydayOf(after)), t.date).toBe(cycleKeyForISO(t.date, paydayOf(before)));
  });
  it("the whole dashboard is identical: rollover, the savings streak, income per period, the six-month trend, totals", () => {
    const before = computeDashboard(history());
    const after = computeDashboard(migrateFinancials(history()));
    expect(before.streaks.length).toBeGreaterThan(0); // the history forms a streak, so it's compared, not absent on both sides
    expect(after).toEqual(before);
  });
  it("the stored income history is untouched", () => {
    expect(migrateFinancials(history()).incomeHistory).toEqual(history().incomeHistory);
  });
});

describe("the period functions read the log (what PR 2's change will write)", () => {
  // The payday changed from the 27th to the 5th, from the period keyed 2027-01 on.
  const log = [{ fromKey: asCycleKey("1970-01"), day: 27 }, { fromKey: asCycleKey("2027-01"), day: 5 }];
  const span = (k: string) => { const b = cycleBounds(asCycleKey(k), log); return [b.start.toDateString(), b.end.toDateString()]; };
  it("a past period keeps its dates", () => {
    expect(span("2026-11")).toEqual([new Date(2026, 10, 27).toDateString(), new Date(2026, 11, 27).toDateString()]);
  });
  it("the period before the change ends where the new one starts", () => {
    expect(span("2026-12")).toEqual([new Date(2026, 11, 27).toDateString(), new Date(2027, 0, 5).toDateString()]);
  });
  it("from the change on, the new day", () => {
    expect(span("2027-01")).toEqual([new Date(2027, 0, 5).toDateString(), new Date(2027, 1, 5).toDateString()]);
  });
  it("a date belongs to the period whose dates hold it", () => {
    expect(cycleKeyForISO("2027-01-03", log)).toBe("2026-12");
    expect(cycleKeyForISO("2027-01-05", log)).toBe("2027-01");
    expect(cycleKeyForISO("2026-12-26", log)).toBe("2026-11");
    expect(isInCycle("2027-01-04", asCycleKey("2026-12"), log)).toBe(true);
    const list = [{ date: "2026-12-26" }, { date: "2026-12-28" }, { date: "2027-01-04" }, { date: "2027-01-05" }];
    expect(transactionsInCycle(list, asCycleKey("2026-12"), log).map((t) => t.date)).toEqual(["2026-12-28", "2027-01-04"]);
  });
  it("progress through a short period", () => {
    vi.setSystemTime(new Date(2027, 0, 2, 12, 0));
    expect(cycleProgress(new Date(), log)).toEqual({ daysInto: 7, daysInCycle: 9 });
  });
  it("before the log's first entry: the default day, 1", () => {
    const late = [{ fromKey: asCycleKey("2026-06"), day: 27 }];
    const b = cycleBounds(asCycleKey("2026-03"), late);
    expect([b.start.getDate(), b.start.getMonth()]).toEqual([1, 2]);
  });
});

describe("pins added after the code (each one's perturbation needs it)", () => {
  it("a copy that already has a log keeps it through the migration", () => {
    const log = [{ fromKey: asCycleKey("1970-01"), day: 27 }, { fromKey: asCycleKey("2027-01"), day: 5 }];
    expect(migrateFinancials({ ...history(), paydayLog: log } as LocalFinancials).paydayLog).toEqual(log);
  });
  it("the dashboard reads the log, not the one number: a change to the 5th from November puts today in 5 Dec - 4 Jan", () => {
    const d = { ...migrateFinancials(history()), paydayLog: [{ fromKey: asCycleKey("1970-01"), day: 27 }, { fromKey: asCycleKey("2026-11"), day: 5 }] } as LocalFinancials;
    expect(computeDashboard(d).periodLabel).toBe("5 Dec – 4 Jan");
  });
});

describe("sync", () => {
  it("the log is merged with the payday setting", () => {
    expect(SETTING_FIELDS.payday).toContain("paydayLog");
  });
});
