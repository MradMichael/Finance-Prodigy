// TODO 150 (AUDIT 2.4.201; owner: "loading must survive a NaN already stored"). JSON keeps not-a-number as null. A figure that
// must be there and isn't reads as 0, everywhere stored or pulled data comes in, alike on both sides of a merge. Nothing is
// stamped. A field that may be empty isn't touched; a copy from newer code isn't; a clean account is the same object.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readableNumbers } from "./readableNumbers";
import { DEFAULT_DATA, CURRENT_SCHEMA_VERSION, loadData, saveData, migrateFinancials, migrateIfOlder, type LocalFinancials } from "./localData";
import { activateSessionKey, encryptJSON, decryptJSON } from "./crypto";
import { seenOf, saveSeen, loadSeen } from "./syncSeen";
import { fetchAndMerge, mergeAndPush, mergeCopyIntoLocal, pullFromServer } from "./syncService";

vi.mock("./auth", () => ({ getRecoveryTokenForSync: async () => null, getSession: () => ({ userId: "u1", email: "u1@example.invalid", name: "U" }) }));

const EMPTY = null as unknown as number;
const AT = "2026-11-20T09:00:00.000Z";
const CAR = { id: "a1", name: "Car", value: EMPTY, currency: "USD", createdAt: AT, updatedAt: AT };
const LOAN = { id: "d1", name: "Loan", openingBalance: EMPTY, balance: EMPTY, apr: EMPTY, minPayment: EMPTY, currency: "USD", createdAt: AT, updatedAt: AT };
const BIKE = { id: "g1", name: "Bike", emoji: "B", targetAmount: EMPTY, currentAmount: EMPTY, openingAmount: 100, currency: "USD", targetDate: "2027-03-01", createdAt: AT, updatedAt: AT };
const RENT = { id: "r1", name: "Rent", emoji: "R", amount: EMPTY, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: "2026-06-01", endDate: null, totalAmount: null, createdAt: AT, updatedAt: AT };
const WALLET = { id: "b1", name: "Wallet", paymentMethod: "cash", currency: "USD", startingBalance: EMPTY, startingDate: "2026-11-01" };
const ROW = { id: "t1", amount: 12, currency: "USD", bucket: "NEEDS", description: "Tea", date: "2026-11-20", efAmount: null, cycleDate: null, debtAdjustment: null, createdAt: AT, updatedAt: AT };
const MONTHS = [{ ym: "2026-10", value: 5000, at: AT }, { ym: "2026-11", value: EMPTY, at: AT }, { ym: "2026-12", value: 5100, at: AT }];
const broken = (o: object = {}) => ({ ...DEFAULT_DATA, income: 3000, syncChoice: { enabled: true, decidedAt: AT }, assets: [CAR], debts: [LOAN], goals: [BIKE], recurring: [RENT], trackedBalances: [WALLET], transactions: [ROW], netWorthHistory: MONTHS, ...o }) as unknown as LocalFinancials;

const READ = {
  assets: [{ ...CAR, value: 0 }],
  debts: [{ ...LOAN, openingBalance: 0, balance: 0, apr: 0, minPayment: 0 }],
  goals: [{ ...BIKE, targetAmount: 0, currentAmount: 0 }],
  recurring: [{ ...RENT, amount: 0 }],
  trackedBalances: [{ ...WALLET, startingBalance: 0 }],
  netWorthHistory: [MONTHS[0], MONTHS[2]],
};
// The other lists (309 digits in their boxes did the same; a lira entry in a trip stopped Trips).
const OTHERS = {
  transactions: [{ ...ROW, amount: EMPTY }],
  wishlist: [{ id: "w1", name: "Stool", emoji: "W", price: EMPTY, currency: "USD", priority: "low", createdAt: AT, updatedAt: AT }],
  trips: [{ id: "t1", name: "Rome", startDate: "2026-12-01", endDate: "2026-12-05", budgetUSD: EMPTY, createdAt: AT, updatedAt: AT }],
  foreignEntries: [{ id: "f1", kind: "spend", code: "EUR", amount: EMPTY, date: "2026-12-01", description: "Tea", createdAt: AT, updatedAt: AT }],
};
const lists = (d: LocalFinancials) => Object.fromEntries(Object.keys(READ).map((k) => [k, d[k as keyof LocalFinancials]]));

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); activateSessionKey(new Uint8Array(32).fill(7)); sessionStorage.setItem("essa_st_v1", "t"); }); // signed in
afterEach(() => { vi.unstubAllGlobals(); });

describe("a figure that must be there and isn't", () => {
  it("reads as 0 in each list; a month of net worth without one is left out; nothing else changes", () => {
    const d = broken();
    expect(readableNumbers(d)).toEqual({ ...d, ...READ });
  });
  it.each([["not a number", NaN], ["infinity", Infinity], ["minus infinity", -Infinity], ["empty", null]])("%s, in memory too", (_w, v) => {
    expect(readableNumbers(broken({ assets: [{ ...CAR, value: v }] })).assets).toEqual(READ.assets);
  });
  it("each figure by itself, with the record's others kept", () => {
    const good = { ...LOAN, openingBalance: 900, balance: 900, apr: 9, minPayment: 25 };
    for (const f of ["openingBalance", "balance", "apr", "minPayment"]) {
      expect(readableNumbers(broken({ debts: [{ ...good, [f]: null }] })).debts).toEqual([{ ...good, [f]: 0 }]);
    }
    const goal = { ...BIKE, targetAmount: 900, currentAmount: 10 };
    for (const f of ["targetAmount", "currentAmount"]) expect(readableNumbers(broken({ goals: [{ ...goal, [f]: null }] })).goals).toEqual([{ ...goal, [f]: 0 }]);
  });
  it("an entry's amount, a wish's price, a trip's budget, a foreign cash amount", () => {
    const d = broken({ ...READ, ...OTHERS });
    expect(readableNumbers(d)).toEqual({ ...d, transactions: [{ ...ROW, amount: 0 }], wishlist: [{ ...OTHERS.wishlist[0], price: 0 }], trips: [{ ...OTHERS.trips[0], budgetUSD: 0 }], foreignEntries: [{ ...OTHERS.foreignEntries[0], amount: 0 }] });
  });
  it("only the record that has one: the others are the same objects", () => {
    const ok = { ...CAR, id: "a2", value: 5 };
    const out = readableNumbers(broken({ assets: [ok, CAR] }));
    expect(out.assets[0]).toBe(ok);
    expect(out.assets[1]).toEqual({ ...CAR, value: 0 });
  });
  it("the edit time isn't moved", () => {
    expect(readableNumbers(broken()).assets[0].updatedAt).toBe(AT);
    expect(readableNumbers(broken()).netWorthHistory.map((h) => h.at)).toEqual([AT, AT]);
  });
});

describe("what isn't touched", () => {
  it("fields that may be empty: a recurring total, an entry's safety net, debt correction and cycle, a goal's opening amount, a check-in not made", () => {
    const d = broken({ assets: [], debts: [], netWorthHistory: [], goals: [{ ...BIKE, targetAmount: 5, currentAmount: 0, openingAmount: null }], recurring: [{ ...RENT, amount: 5 }], trackedBalances: [{ ...WALLET, startingBalance: 5, actualBalance: null }] });
    expect(readableNumbers(d)).toBe(d);
  });
  it("a field that is missing altogether (an older copy, before its step)", () => {
    const { openingBalance: _o, ...old } = { ...LOAN, balance: 5, apr: 0, minPayment: 0 };
    const d = broken({ assets: [], debts: [old], goals: [], recurring: [], trackedBalances: [], netWorthHistory: [] });
    expect(readableNumbers(d)).toBe(d);
  });
  it("a clean account is the same object", () => {
    const d = broken(READ);
    expect(readableNumbers(d)).toBe(d);
  });
  it("what isn't an account, or lacks a list", () => {
    for (const x of [null, undefined, "x", 5, [], {}, { assets: "x" }, { assets: null }, { assets: [null, "x"] }]) expect(readableNumbers(x as unknown as LocalFinancials)).toBe(x);
  });
  it("a copy from newer code", () => {
    const d = broken({ schemaVersion: CURRENT_SCHEMA_VERSION + 1 });
    expect(readableNumbers(d)).toBe(d);
    expect(migrateFinancials(d).assets).toEqual([CAR]);
    expect(migrateIfOlder(d)).toBe(d);
  });
});

describe("everywhere data comes in", () => {
  async function store(d: LocalFinancials) { localStorage.setItem("essa_data_u1", await encryptJSON(JSON.stringify(d))); }
  it("loaded from this device; the stored record isn't rewritten by it", async () => {
    await store(broken());
    const before = localStorage.getItem("essa_data_u1");
    expect(lists(await loadData("u1"))).toEqual(READ);
    expect(localStorage.getItem("essa_data_u1")).toBe(before);
  });
  it("an older copy, as its steps run", async () => {
    const old = broken({ schemaVersion: CURRENT_SCHEMA_VERSION - 1 });
    expect(lists(migrateFinancials(old))).toEqual(READ);
    expect(lists(migrateIfOlder(old))).toEqual(READ);
  });
  it("a copy at this version, brought into a merge", () => { expect(lists(migrateIfOlder(broken()))).toEqual(READ); });
  it("saved: what is written is readable (an import, a restore, a figure in memory)", async () => {
    await saveData(broken({ assets: [{ ...CAR, value: NaN }] }), "u1");
    const stored = JSON.parse(await decryptJSON(localStorage.getItem("essa_data_u1")!));
    expect(stored.assets).toEqual(READ.assets);
    expect(stored.netWorthHistory).toEqual(READ.netWorthHistory);
  });
  const serve = (data: unknown) => vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => (String(url).includes("pull") ? { ok: true, data, syncedAt: AT, hasRecoveryCode: false } : { ok: true, syncedAt: AT }) })));
  it("pulled, for a first sign-in or a restore", async () => {
    serve(broken());
    const r = await pullFromServer("u1@example.invalid");
    expect(r.ok && lists(r.data)).toEqual(READ);
  });
  it("pulled, from newer code: as it is", async () => {
    const d = broken({ schemaVersion: CURRENT_SCHEMA_VERSION + 1 });
    serve(d);
    const r = await pullFromServer("u1@example.invalid");
    expect(r.ok && r.data).toBe(d);
  });
  it("a kept copy, merged in", async () => {
    const r = await mergeCopyIntoLocal({ ...DEFAULT_DATA, income: 3000 } as LocalFinancials, broken());
    expect(r.newerVersion).toBe(false);
    if (!r.newerVersion) expect(r.mergedData.assets.concat()).toEqual([]); // first merge: this device's lists stand
    await saveSeen("u1", { ...DEFAULT_DATA, income: 3000 } as LocalFinancials);
    const s = await mergeCopyIntoLocal({ ...DEFAULT_DATA, income: 3000 } as LocalFinancials, broken());
    if (!s.newerVersion) expect(s.mergedData.assets).toEqual(READ.assets);
  });

  describe("two devices that both hold one: nothing to merge, nothing to say", () => {
    it.each([["with a record of the last sync", true], ["with none", false]])("the fetch, %s", async (_w, seen) => {
      if (seen) { localStorage.setItem("essa_seen_u1", await encryptJSON(JSON.stringify(seenOf(broken())))); expect(await loadSeen("u1")).not.toBeNull(); }
      await store(broken());
      const local = await loadData("u1");
      serve(broken());
      const r = await fetchAndMerge("u1@example.invalid", () => local);
      expect(r).toMatchObject({ ok: true, localChanged: false, serverBehind: false, addedFromServer: 0, clashes: [], nonTransactionDivergence: [], conflictDetails: [] });
      if (r.ok && !r.skipped) expect(lists(r.mergedData)).toEqual(READ);
    });
    it("a conflict's merge: no clash", async () => {
      localStorage.setItem("essa_seen_u1", await encryptJSON(JSON.stringify(seenOf(broken()))));
      await store(broken());
      serve(broken());
      const r = await mergeAndPush("u1@example.invalid", await loadData("u1"));
      expect(r).toMatchObject({ ok: true, clashes: [], nonTransactionDivergence: [] });
    });
    it("one device's later real edit wins over the empty figure, with nothing said", async () => {
      localStorage.setItem("essa_seen_u1", await encryptJSON(JSON.stringify(seenOf(readableNumbers(broken())))));
      await store(broken());
      serve(broken({ assets: [{ ...CAR, value: 8500, updatedAt: "2026-12-01T10:00:00.000Z" }] }));
      const r = await fetchAndMerge("u1@example.invalid", () => readableNumbers(broken()));
      if (!r.ok || r.skipped) throw new Error("no merge");
      expect(r.mergedData.assets[0].value).toBe(8500);
      expect(r.clashes).toEqual([]);
    });
  });
});
