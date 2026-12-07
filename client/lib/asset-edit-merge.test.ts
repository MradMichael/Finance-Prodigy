// TODO 145: two devices' edits of one asset, through today's merge (pinned; the plan's run, `todo145/asset-merge-run`). The
// whole asset is one record: the later edit wins, and when both devices changed it the notice says so. Both devices end the
// same. Edited on one and removed on the other: removed, nothing said (the rule for every list; not changed here). E3 (its own
// PR, 2026-12-05) adds the two figures to the notice when the values differ (lib/asset-clash-figures.test.ts).
import { it, expect } from "vitest";
import { DEFAULT_DATA, edited, recordDeletion, type LocalFinancials, type StoredAsset } from "./localData";
import { mergeFinancials } from "./syncMerge";
import { clashSentence } from "./syncService";
import { seenOf } from "./syncSeen";

const T0 = new Date("2026-12-02T10:00:00.000Z");
const CAR: StoredAsset = { id: "a1", name: "Car", value: 10000, currency: "USD", createdAt: "2026-09-15T09:00:00.000Z" };
const base = { ...DEFAULT_DATA, income: 3000, assets: [CAR] } as LocalFinancials;
const withCar = (patch: Partial<StoredAsset>, at: string) => ({ ...base, assets: [edited({ ...CAR, ...patch }, at)] }) as LocalFinancials;
function both(a: LocalFinancials, b: LocalFinancials) {
  const one = mergeFinancials(a, b, T0, seenOf(base)), two = mergeFinancials(b, a, T0, seenOf(base));
  expect(two.data.assets).toEqual(one.data.assets);
  return { assets: one.data.assets, said: one.clashes.map(clashSentence) };
}
const SAID = ['Both devices changed the asset "Car". Kept the later change, $8,500. The other change, $9,000, wasn\'t kept.']; // E3

it("both changed the value: the later edit, and the notice says so", () => {
  const r = both(withCar({ value: 9000 }, "2026-12-01T10:00:00.000Z"), withCar({ value: 8500 }, "2026-12-01T11:00:00.000Z"));
  expect(r.assets.map((x) => x.value)).toEqual([8500]);
  expect(r.said).toEqual(SAID);
});

it("one the value, one the name: the later edit's whole record (one device's value lost), the sentence naming the record kept", () => {
  const r = both(withCar({ value: 9000 }, "2026-12-01T10:00:00.000Z"), withCar({ name: "Old car" }, "2026-12-01T11:00:00.000Z"));
  expect(r.assets).toMatchObject([{ name: "Old car", value: 10000 }]);
  expect(r.said).toEqual(['Both devices changed the asset "Old car". Kept the later change, $10,000. The other change, $9,000, wasn\'t kept.']); // E3: the value lost is named
});

it("only one changed: that one, nothing said", () => {
  const r = both(withCar({ value: 9000 }, "2026-12-01T10:00:00.000Z"), base);
  expect(r.assets.map((x) => x.value)).toEqual([9000]);
  expect(r.said).toEqual([]);
});

it("edited on one, removed on the other: removed, nothing said, even when the edit is later", () => {
  const removed = { ...base, assets: [], deletedKeys: recordDeletion(base, "assets", "a1", new Date("2026-12-01T10:00:00.000Z")) } as LocalFinancials;
  const r = both(withCar({ value: 9000 }, "2026-12-01T11:00:00.000Z"), removed);
  expect(r.assets).toEqual([]);
  expect(r.said).toEqual([]);
});
