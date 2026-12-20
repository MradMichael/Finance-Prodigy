// The owner's clearing rule (2026-12-07): a stored notice (a clash record, with its figures) is dropped once it's older than
// 30 days at any app open too, not only at a merge, so a device with backup off doesn't keep its figures for ever. Opening
// the account (loadData) drops them from all four lists and writes the copy back at once, with no edit time; a newer copy
// (from newer code) is left as it is; nothing old, nothing written. The data's schema version is 12 (the owner's checklist:
// this changes stored data).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { DEFAULT_DATA, CURRENT_SCHEMA_VERSION, saveData, loadData, migrateFinancials, dropOldClashRecords, type LocalFinancials } from "./localData";
import { CLASH_RECORD_DAYS, type ClashRecord } from "./syncMerge";
import { withCurrencyBook } from "./currencyBook";
import { activateSessionKey, decryptJSON } from "./crypto";

const NOW = new Date("2026-12-07T10:00:00.000Z");
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();
const rec = (id: string, days: number, extra: object = {}) => ({ kind: "asset", name: "Car", later: true, key: "a1", id, at: at(days), ...extra }) as ClashRecord;
const copy = (o: Partial<LocalFinancials> = {}) => ({
  ...DEFAULT_DATA, income: 3000, settingsUpdatedAt: { income: "2026-11-01T00:00:00.000Z" },
  clashRecords: [rec("old", 31, { kept: 8500, other: 9000, currency: "USD" }), rec("new", 29)],
  transactionClashRecords: [rec("t-old", 45)],
  balanceClashRecords: [rec("b-new", 2)],
  correctionClashRecords: [rec("c-old", 31)],
  ...o,
}) as LocalFinancials;
const stored = () => localStorage.getItem("essa_data_u1");

beforeEach(() => { localStorage.clear(); activateSessionKey(new Uint8Array(32).fill(7)); vi.useFakeTimers({ now: NOW, shouldAdvanceTime: true }); });
afterEach(() => { vi.useRealTimers(); });

describe("dropOldClashRecords", () => {
  it("drops every record older than 30 days from all four lists, and keeps the rest", () => {
    const out = dropOldClashRecords(copy(), NOW);
    expect(out.clashRecords!.map((r) => r.id)).toEqual(["new"]);
    expect(out.transactionClashRecords).toBeUndefined();
    expect(out.balanceClashRecords!.map((r) => r.id)).toEqual(["b-new"]);
    expect(out.correctionClashRecords).toBeUndefined();
    expect(CLASH_RECORD_DAYS).toBe(30);
  });
  it("nothing old: the same copy back", () => {
    const d = copy({ clashRecords: [rec("new", 29)], transactionClashRecords: undefined, correctionClashRecords: undefined });
    expect(dropOldClashRecords(d, NOW)).toBe(d);
  });
  it("exactly 30 days: kept (as the merge keeps it)", () => {
    expect(dropOldClashRecords(copy({ clashRecords: [rec("edge", 30)] }), NOW).clashRecords!.map((r) => r.id)).toEqual(["edge"]);
  });
});

describe("at every open (loadData)", () => {
  it("the old records are gone from the stored copy, written back once, with no edit time stamped", async () => {
    await saveData(copy(), "u1");
    const opened = await loadData("u1");
    expect(opened.clashRecords!.map((r) => r.id)).toEqual(["new"]);
    expect(opened.settingsUpdatedAt).toEqual({ income: "2026-11-01T00:00:00.000Z" });
    // The stored copy itself, not only what loadData hands back (which is cleared either way): the save is a v12 copy, so
    // only the clearing can make loadData write it.
    const saved = JSON.parse(await decryptJSON(stored()!)) as LocalFinancials;
    expect(saved.clashRecords!.map((r) => r.id)).toEqual(["new"]);
    expect(saved.transactionClashRecords).toBeUndefined();
    expect(saved.balanceClashRecords!.map((r) => r.id)).toEqual(["b-new"]);
    expect(saved.correctionClashRecords).toBeUndefined();
    expect(saved.settingsUpdatedAt).toEqual({ income: "2026-11-01T00:00:00.000Z" });
    const again = stored();
    const reopened = await loadData("u1");
    expect(reopened.clashRecords!.map((r) => r.id)).toEqual(["new"]);
    expect(stored()).toBe(again); // nothing left to drop: not written again
  });
  it("nothing old: the copy isn't rewritten", async () => {
    await saveData(copy({ clashRecords: [rec("new", 29)], transactionClashRecords: undefined, correctionClashRecords: undefined }), "u1");
    const before = stored();
    await loadData("u1");
    expect(stored()).toBe(before);
  });
  it("a copy from newer code is left as it is", async () => {
    await saveData(copy({ schemaVersion: CURRENT_SCHEMA_VERSION + 1 }), "u1");
    const before = stored();
    const opened = await loadData("u1");
    expect(opened.clashRecords!.map((r) => r.id)).toEqual(["old", "new"]);
    expect(stored()).toBe(before);
  });
});

describe("the schema version (the owner's checklist)", () => {
  it("is 18 (the payday log 13, the early salary 14, TODO 171; the currency list 15, 9-N phase 1)", () => expect(CURRENT_SCHEMA_VERSION).toBe(18)); // 9-N phase 1 took v15 (the currency list); plan D's v16 (the planned categories); the skipped month's v17 (PR 2 follow-up); the month-before payday's v18
  it("a v11 copy becomes the current version with nothing else changed (v12; v13 adds only the payday log, TODO 171; v14 moves nothing, A2)", () => {
    const v11 = JSON.parse(JSON.stringify({ ...copy(), schemaVersion: 11 }));
    expect(migrateFinancials(v11)).toEqual({ ...withCurrencyBook(v11), schemaVersion: 18, paydayLog: [{ fromKey: "1970-01", day: v11.cycleStartDay ?? 1 }] }); // v15 (9-N phase 1) only adds the currency list and rates; plan D's v16 (the planned categories); v17 only raises the version
  });
});
