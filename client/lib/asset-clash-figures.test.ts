// TODO 145's E3 (owner-decided 2026-12-01; go 2026-12-05): when both devices changed an asset and its two values differ, the
// notice gives both figures: 'Both devices changed the asset "Car". Kept the later change, $8,500. The other change, $9,000,
// wasn't kept.' (the owner's wording, 2026-12-07; the plan's was "— kept the later change ($8,500, was $9,000)"). The figures
// are kept in the copy's clash record (`clashRecords`), so every device says them, the one whose change was overridden too, and
// after a reload. Only when both are figures and they differ. The other sentence (no later edit) is as before; a record
// without figures (made before, or by older code), or a clash on names only, says "Kept the later change." alone. The data's schema version was 11 for E3 (12 since the clearing at every open, 2026-12-07): the owner's rule
// (2026-12-04), every change to how data is stored bumps it.
import { describe, it, expect, beforeEach } from "vitest";
import { DEFAULT_DATA, edited, CURRENT_SCHEMA_VERSION, migrateFinancials, isFromNewerVersion, type LocalFinancials, type StoredAsset } from "./localData";
import { mergeFinancials, type ClashRecord } from "./syncMerge";
import { withCurrencyBook } from "./currencyBook";
import { clashSentence } from "./syncService";
import { takeUnseenClashes } from "./clashNotice";
import { seenOf } from "./syncSeen";
import { activateSessionKey } from "./crypto";

beforeEach(() => { localStorage.clear(); activateSessionKey(new Uint8Array(32).fill(7)); });

const T0 = new Date("2026-12-05T10:00:00.000Z");
const A1 = "2026-12-04T10:00:00.000Z", A2 = "2026-12-04T11:00:00.000Z";
const CAR: StoredAsset = { id: "a1", name: "Car", value: 10000, currency: "USD", createdAt: "2026-09-15T09:00:00.000Z" };
const FLAT: StoredAsset = { id: "a2", name: "Flat", value: 900_000_000, currency: "LBP", lbpRateAtEntry: 89_500, createdAt: "2026-08-01T09:00:00.000Z" };
const base = { ...DEFAULT_DATA, income: 3000, assets: [CAR, FLAT] } as LocalFinancials;
const changed = (id: string, patch: Partial<StoredAsset>, at: string) =>
  ({ ...base, assets: base.assets.map((a) => (a.id === id ? edited({ ...a, ...patch }, at) : a)) }) as LocalFinancials;
/** The merge on either device: the same records. */
function both(a: LocalFinancials, b: LocalFinancials) {
  const one = mergeFinancials(a, b, T0, seenOf(base)), two = mergeFinancials(b, a, T0, seenOf(base));
  expect(two.data.clashRecords).toEqual(one.data.clashRecords);
  return { records: (one.data.clashRecords ?? []) as ClashRecord[], said: (one.data.clashRecords ?? []).map(clashSentence), data: one.data };
}

describe("the figures", () => {
  it("both changed the value: the later kept, and the record and the notice carry both figures", () => {
    const r = both(changed("a1", { value: 9000 }, A1), changed("a1", { value: 8500 }, A2));
    expect(r.records).toEqual([expect.objectContaining({ kind: "asset", name: "Car", later: true, key: "a1", kept: 8500, other: 9000, currency: "USD" })]);
    expect(r.said).toEqual(['Both devices changed the asset "Car". Kept the later change, $8,500. The other change, $9,000, wasn\'t kept.']);
  });

  it("a lira asset: in lira", () => {
    const r = both(changed("a2", { value: 950_000_000 }, A1), changed("a2", { value: 1_000_000_000 }, A2));
    expect(r.said).toEqual(['Both devices changed the asset "Flat". Kept the later change, L£1,000,000,000. The other change, L£950,000,000, wasn\'t kept.']);
  });

  it("one changed the value, the other the name: the kept record's value, and the one lost", () => {
    const r = both(changed("a1", { value: 9000 }, A1), changed("a1", { name: "Old car" }, A2));
    expect(r.said).toEqual(['Both devices changed the asset "Old car". Kept the later change, $10,000. The other change, $9,000, wasn\'t kept.']);
  });

  it("the two values the same (only the names changed): no figures", () => {
    const r = both(changed("a1", { name: "Car A" }, A1), changed("a1", { name: "Car B" }, A2));
    expect(r.records[0]).not.toHaveProperty("kept");
    expect(r.records[0]).not.toHaveProperty("other");
    expect(r.said).toEqual(['Both devices changed the asset "Car B". Kept the later change.']);
  });

  it("a value missing on either side: no figures", () => {
    for (const [x, y] of [[null, 8500], [9000, null]] as const) {
      const r = both(changed("a1", { value: x }, A1), changed("a1", { value: y }, A2));
      expect(r.records[0]).not.toHaveProperty("kept");
      expect(r.said).toEqual(['Both devices changed the asset "Car". Kept the later change.']);
    }
  });

  it("no later edit (the same edit time): the other sentence, as before", () => {
    const r = both(changed("a1", { value: 9000 }, A1), changed("a1", { value: 8500 }, A1));
    expect(r.said).toEqual(['Your devices had different versions of the asset "Car" — ESSA kept one of them.']);
  });

  it("a record without figures (made before this, or by older code): the plain form, \"Kept the later change.\"", () => {
    expect(clashSentence({ kind: "asset", name: "Car", later: true })).toBe('Both devices changed the asset "Car". Kept the later change.');
  });

  it("the other kinds: as before", () => {
    expect(clashSentence({ kind: "goal", name: "Laptop", later: true })).toBe('Both devices changed the goal "Laptop". Kept the later change.');
  });
});

describe("kept in the copy", () => {
  it("another device, or this one after a reload, says the figures from the stored record", async () => {
    const r = both(changed("a1", { value: 9000 }, A1), changed("a1", { value: 8500 }, A2));
    const reloaded = migrateFinancials(JSON.parse(JSON.stringify(r.data)));
    const shown = await takeUnseenClashes("u2", reloaded, T0);
    expect(shown.map(clashSentence)).toEqual(['Both devices changed the asset "Car". Kept the later change, $8,500. The other change, $9,000, wasn\'t kept.']);
  });
});

describe("the schema version (the owner's rule, 2026-12-04)", () => {
  it("is 18 (E3 took 11; the clearing at every open 12; the payday log 13; the early salary 14; the currency list 15, the planned categories 16)", () => expect(CURRENT_SCHEMA_VERSION).toBe(18)); // 9-N phase 1 took v15 (the currency list); plan D's v16 (the planned categories); the skipped month's v17 (PR 2 follow-up); the month-before payday's v18

  it("a v10 copy becomes the current version with nothing else changed (its records keep no figures, and read in the plain form)", () => {
    const record: ClashRecord = { kind: "asset", name: "Car", later: true, key: "a1", at: "2026-12-01T10:00:00.000Z", id: "r1" };
    const v10 = { ...base, schemaVersion: 10, clashRecords: [record] } as LocalFinancials;
    const out = migrateFinancials(JSON.parse(JSON.stringify(v10)));
    // TODO 171 (v13): the payday log's one entry, from 1970-01 with the payday as it is, is the only other change.
    expect(out).toEqual({ ...withCurrencyBook(JSON.parse(JSON.stringify(v10))), schemaVersion: 18, paydayLog: [{ fromKey: "1970-01", day: v10.cycleStartDay ?? 1 }] }); // v14 (A2) moves nothing; v15 (9-N phase 1) only adds the currency list and rates; plan D's v16 (the planned categories); v17 only raises the version
    expect(out.clashRecords!.map(clashSentence)).toEqual(['Both devices changed the asset "Car". Kept the later change.']);
  });

  it("a v18 copy isn't from newer code; a v19 one is", () => {
    expect(isFromNewerVersion({ ...base, schemaVersion: 18 })).toBe(false);
    expect(isFromNewerVersion({ ...base, schemaVersion: 19 })).toBe(true);
  });
});
