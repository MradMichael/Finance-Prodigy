// Plan D: the planned categories are a new stored field, so the schema goes to 16 (the owner's rule: every change to
// how data is stored bumps it). The step from 15 only raises the version; nothing is moved or added.
import { describe, it, expect } from "vitest";
import { CURRENT_SCHEMA_VERSION, DEFAULT_DATA, migrateFinancials, isFromNewerVersion, type LocalFinancials } from "./localData";
import { withCurrencyBook } from "./currencyBook";

describe("schema 16 (plan D)", () => {
  it("is 18", () => expect(CURRENT_SCHEMA_VERSION).toBe(19));
  it("15 to 16, and on to 17, only raises the version", () => {
    const v15 = { ...DEFAULT_DATA, schemaVersion: 15, income: 1200, billHintsSetAside: ["gym|USD"] } as LocalFinancials;
    expect(migrateFinancials(v15)).toEqual({ ...withCurrencyBook(v15), schemaVersion: 19 }); // the currency list is rebuilt at every load, as before; v17 (PR 2 follow-up) only raises the version
  });
  it("a copy at 19 is not from a newer version; one at 20 is", () => {
    expect(isFromNewerVersion({ ...DEFAULT_DATA, schemaVersion: 19 })).toBe(false);
    expect(isFromNewerVersion({ ...DEFAULT_DATA, schemaVersion: 20 })).toBe(true);
  });
});
