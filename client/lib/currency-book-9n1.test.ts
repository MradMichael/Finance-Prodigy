// Phase 9-N, phase 1 (multi-currency plan "ESSA beyond two currencies", approved by the owner 2026-12-12: "Build
// phases 1 to 3"): the data model and its migration. Each account gets a currency list (`currencies`) and a rates map
// (`rates`), and nothing reads either yet. USD and LBP are the two ledger currencies; each code already on a foreign
// cash sheet is listed as a cash currency. `rates.LBP` is a copy of the four LBP rate fields, rebuilt from them each
// time the copy is migrated (every load and every write), so it can never drift from what the app reads today.
// Perturbations (each turns a test here red): the copy leaves out the dated log; the copy is made at the migration
// only, not rebuilt on each write; a cash code taken from a deleted row; the list drops an entry it already had.
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  DEFAULT_DATA, CURRENT_SCHEMA_VERSION, migrateFinancials, recordRateEdit, isFromNewerVersion,
  type LocalFinancials, type StoredTransaction,
} from "./localData";
import { currencyMeta, lbpRateBook, withCurrencyBook, CURRENCY_FROM_START } from "./currencyBook";
import { unknownFieldsOf } from "./syncMerge";
import { computeDashboard } from "./computeDashboard";

const usd = { code: "USD", kind: "iso", role: "ledger", name: "US dollar", symbol: "$", decimals: 2, addedAt: CURRENCY_FROM_START };
const lbp = { code: "LBP", kind: "iso", role: "ledger", name: "Lebanese pound", symbol: "L£", decimals: 0, addedAt: CURRENCY_FROM_START };

function tx(over: Partial<StoredTransaction>): StoredTransaction {
  return {
    id: over.id ?? "t1", amount: 100, currency: "USD", bucket: "WANTS", category: "travel", description: "x",
    date: "2026-11-03", createdAt: "2026-11-03T08:00:00.000Z", paymentMethod: "cash", type: "EXPENSE",
    ...over,
  } as StoredTransaction;
}

/** A copy as schema 14 wrote it: two currencies, a rate log and its older per-period history. */
function v14(over: Partial<LocalFinancials> = {}): LocalFinancials {
  const d: Record<string, unknown> = {
    ...JSON.parse(JSON.stringify(DEFAULT_DATA)),
    schemaVersion: 14,
    lbpRate: 89700,
    lbpRateUpdatedAt: "2026-12-01T07:00:00.000Z",
    lbpRateLog: [{ from: "2026-10-01", value: 89500 }, { from: "2026-12-01", value: 89700, at: "2026-12-01T07:00:00.000Z" }],
    lbpRateHistory: [{ ym: "2026-10", value: 89500 }, { ym: "2026-12", value: 89700 }],
    ...over,
  };
  delete d.currencies;
  delete d.rates;
  return d as unknown as LocalFinancials;
}

describe("9-N phase 1: the schema version", () => {
  it("is 16 (the payday log 13, the early salary 14, the currency list 15, the planned categories 16)", () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(19); // plan D took v16 (the planned categories); the skipped month's v17 (PR 2 follow-up); the month-before payday's v18
  });
  it("a copy at 20 is from newer code and keeps its own currency list and rates", () => {
    const newer = { ...v14(), schemaVersion: 20, currencies: [usd], rates: { LBP: { live: 1, log: [] } } } as unknown as LocalFinancials;
    expect(isFromNewerVersion(newer)).toBe(true);
    const out = migrateFinancials(newer);
    expect(out.currencies).toEqual([usd]);
    expect(out.rates).toEqual({ LBP: { live: 1, log: [] } });
  });
});

describe("9-N phase 1: the migration only adds", () => {
  it("adds USD and LBP as ledger currencies and copies the four LBP rate fields into rates.LBP", () => {
    const out = migrateFinancials(v14());
    expect(out.schemaVersion).toBe(19); // plan D took v16 (the planned categories); the skipped month's v17 (PR 2 follow-up); the month-before payday's v18
    expect(out.currencies).toEqual([usd, lbp]);
    expect(out.rates).toEqual({
      LBP: {
        live: 89700, updatedAt: "2026-12-01T07:00:00.000Z",
        log: [{ from: "2026-10-01", value: 89500 }, { from: "2026-12-01", value: 89700, at: "2026-12-01T07:00:00.000Z" }],
        history: [{ ym: "2026-10", value: 89500 }, { ym: "2026-12", value: 89700 }],
      },
    });
  });

  it("keeps every other field exactly as it was", () => {
    const before = v14({
      transactions: [tx({ id: "a", currency: "LBP", amount: 895000, lbpRateAtEntry: 89500 })],
      cycleStartDay: 27,
    });
    const out = migrateFinancials(JSON.parse(JSON.stringify(before))) as unknown as Record<string, unknown>;
    const { currencies, rates, schemaVersion, ...rest } = out;
    expect(currencies).toBeDefined();
    expect(rates).toBeDefined();
    expect(schemaVersion).toBe(19); // plan D took v16 (the planned categories); the skipped month's v17 (PR 2 follow-up); the month-before payday's v18
    const { schemaVersion: _v, ...beforeRest } = JSON.parse(JSON.stringify(before));
    expect(JSON.parse(JSON.stringify(rest))).toEqual(beforeRest);
  });

  it("lists each code on a foreign cash sheet as a cash currency, from the first day it was used", () => {
    const out = migrateFinancials(v14({
      transactions: [
        tx({ id: "e1", date: "2026-08-20", fx: { code: "EUR", amount: 92, kind: "exchange" } }),
        tx({ id: "e2", date: "2026-07-02", fx: { code: "EUR", amount: 50, kind: "exchange" }, deletedAt: "2026-07-03T09:00:00.000Z" }),
        tx({ id: "t3", date: "2026-06-01" }),
      ],
      foreignEntries: [{ id: "f1", kind: "in", code: "GBP", amount: 20, date: "2026-09-05", description: "gift", createdAt: "2026-09-05T09:00:00.000Z", updatedAt: "2026-09-05T09:00:00.000Z" }],
    }));
    expect(out.currencies?.map((c) => [c.code, c.role, c.addedAt])).toEqual([
      ["USD", "ledger", CURRENCY_FROM_START],
      ["LBP", "ledger", CURRENCY_FROM_START],
      ["EUR", "cash", "2026-08-20"], // the deleted July exchange doesn't count
      ["GBP", "cash", "2026-09-05"],
    ]);
    expect(out.currencies?.find((c) => c.code === "EUR")).toMatchObject({ kind: "iso", name: "Euro", symbol: "€", decimals: 2 });
  });

  it("a copy with no rate log or history copies empty lists, and no edit time when there was none", () => {
    const out = migrateFinancials(v14({ lbpRateLog: undefined, lbpRateHistory: undefined, lbpRateUpdatedAt: undefined }));
    expect(out.rates).toEqual({ LBP: { live: 89700, log: [], history: [] } });
  });

  it("a new account starts with the same list and rates as a migrated one", () => {
    expect(DEFAULT_DATA.currencies).toEqual([usd, lbp]);
    expect(DEFAULT_DATA.rates).toEqual({ LBP: { live: 89500, log: [], history: [] } });
    // PR 60's payday log is filled in at the first migration (localData.test.ts pins the same); nothing else differs.
    expect(migrateFinancials(undefined)).toEqual({ ...DEFAULT_DATA, paydayLog: [{ fromKey: "1970-01", day: 1 }] });
  });
});

describe("9-N phase 1: rates.LBP can't drift from the LBP fields", () => {
  it("a rate edit is copied the next time the copy is migrated (every load and every write)", () => {
    const now = new Date(2026, 11, 12, 10, 0);
    const edited = recordRateEdit(migrateFinancials(v14()), 90000, now);
    const out = migrateFinancials(edited);
    expect(out.rates?.LBP).toEqual(lbpRateBook(edited));
    expect(out.rates?.LBP.live).toBe(90000);
    expect(out.rates?.LBP.log.at(-1)).toMatchObject({ from: "2026-12-12", value: 90000 });
  });

  it("a stale copy on a current-version copy is replaced, not kept", () => {
    const current = { ...migrateFinancials(v14()), rates: { LBP: { live: 1, log: [], history: [] } } };
    expect(migrateFinancials(current).rates?.LBP.live).toBe(89700);
  });

  it("migrating twice is the same as once, through a save and a load", () => {
    const once = migrateFinancials(v14({ foreignEntries: [{ id: "f1", kind: "in", code: "GBP", amount: 20, date: "2026-09-05", description: "gift", createdAt: "2026-09-05T09:00:00.000Z", updatedAt: "2026-09-05T09:00:00.000Z" }] }));
    const twice = migrateFinancials(JSON.parse(JSON.stringify(once)));
    expect(twice).toEqual(once);
  });
});

describe("9-N phase 1: the currency list", () => {
  it("an entry already listed is kept as it is, and not listed twice", () => {
    const eurLedger = { code: "EUR", kind: "iso" as const, role: "ledger" as const, name: "Euro", symbol: "€", decimals: 2, addedAt: "2026-12-20" };
    const d = { ...v14({ foreignEntries: [{ id: "f1", kind: "in", code: "EUR", amount: 20, date: "2026-09-05", description: "gift", createdAt: "2026-09-05T09:00:00.000Z", updatedAt: "2026-09-05T09:00:00.000Z" }] }), currencies: [usd, lbp, eurLedger] } as LocalFinancials;
    expect(withCurrencyBook(d).currencies).toEqual([usd, lbp, eurLedger]);
  });

  it("knows each currency's decimals, name and symbol (JPY 0, KWD 3; LBP shown with none, as the app shows it)", () => {
    expect(currencyMeta("USD")).toEqual({ name: "US dollar", symbol: "$", decimals: 2 });
    expect(currencyMeta("LBP")).toEqual({ name: "Lebanese pound", symbol: "L£", decimals: 0 });
    expect(currencyMeta("JPY").decimals).toBe(0);
    expect(currencyMeta("KWD").decimals).toBe(3);
    expect(currencyMeta("AED")).toMatchObject({ decimals: 2 });
    expect(currencyMeta("ZZQ")).toEqual({ name: "ZZQ", symbol: "ZZQ", decimals: 2 }); // not a known code: its own letters
  });
});

describe("9-N phase 1: the sync field table", () => {
  it("knows both new fields, so a merge never takes them for a newer version's", () => {
    const out = migrateFinancials(v14());
    expect(unknownFieldsOf(out)).toEqual({});
  });
});

describe("9-N phase 1: nothing reads the new fields", () => {
  afterEach(() => { vi.useRealTimers(); });
  it("every dashboard figure is the same whatever the currency list and rates hold", () => {
    vi.useFakeTimers({ now: new Date("2026-12-12T10:00:00.000Z") }); // the payload stamps "now"; both runs see the same one
    const base = migrateFinancials(v14({
      income: 2500,
      transactions: [
        tx({ id: "u", amount: 40, date: "2026-12-03" }),
        tx({ id: "l", currency: "LBP", amount: 1_790_000, date: "2026-12-04", lbpRateAtEntry: 89700 }),
      ],
    }));
    const tampered = { ...base, currencies: [], rates: { LBP: { live: 1, log: [{ from: "2000-01-01", value: 1 }], history: [] } } };
    expect(JSON.stringify(computeDashboard(tampered))).toBe(JSON.stringify(computeDashboard(base)));
  });
});
