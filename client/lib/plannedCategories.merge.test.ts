// Plan D: the planned categories are kept in the data (synced, inside the encrypted copy) and merged as one record by
// the fingerprint rule, like "Not a bill": a side that hasn't changed the list since this device's last sync takes the
// other's; when both changed it, or there is no record of the last sync, the union.
import { describe, it, expect } from "vitest";
import { DEFAULT_DATA, type LocalFinancials } from "./localData";
import { mergeFinancials, unknownFieldsOf } from "./syncMerge";
import { seenOf } from "./syncSeen";

const T0 = new Date("2026-12-12T12:00:00.000Z");
const base = (o: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, income: 3000, ...o }) as LocalFinancials;
const merged = (local: LocalFinancials, server: LocalFinancials, last?: LocalFinancials) =>
  mergeFinancials(local, server, T0, last ? seenOf(last) : undefined).data.plannedCategories;

describe("plannedCategories in a merge", () => {
  const before = base({ plannedCategories: ["rent"] });
  it("marked here since the last sync, nothing there: kept", () => {
    expect(merged(base({ plannedCategories: ["rent", "education"] }), before, before)).toEqual(["education", "rent"]);
  });
  it("marked there, nothing here: taken", () => {
    expect(merged(before, base({ plannedCategories: ["rent", "education"] }), before)).toEqual(["education", "rent"]);
  });
  it("unmarked here after the last sync: holds", () => {
    expect(merged(base({ plannedCategories: [] }), before, before)).toEqual([]);
  });
  it("both changed: the union", () => {
    expect(merged(base({ plannedCategories: ["education"] }), base({ plannedCategories: ["rent", "insurance"] }), before)).toEqual(["education", "insurance", "rent"]);
  });
  it("no record of the last sync: the union", () => {
    expect(merged(base({ plannedCategories: ["education"] }), base({ plannedCategories: ["rent"] }))).toEqual(["education", "rent"]);
  });
  it("neither copy has the field: none is added", () => {
    expect("plannedCategories" in mergeFinancials(base(), base(), T0, seenOf(base())).data).toBe(false);
  });
  it("this code knows the field", () => {
    expect(unknownFieldsOf(base({ plannedCategories: ["rent"] }))).toEqual({});
  });
});
