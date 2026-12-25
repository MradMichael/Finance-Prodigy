// Saved data ESSA can't read is never replaced and never shown as an empty account (docs/plans/unreadable-data.md).
// Each case stores a record that loadData can't turn into an account's copy, then checks that opening it is refused,
// that nothing stored changes, and that whatever replaces it later leaves the original under a kept key.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  loadData, saveData, listKeptCopies, keepUnreadableRecord, watchStoredCopy, DEFAULT_DATA, CURRENT_SCHEMA_VERSION,
  type LocalFinancials, type StoredTransaction,
} from "./localData";
import { activateSessionKey, encryptJSON, decryptJSON } from "./crypto";

const KEY = "essa_data_u1";
const UNREADABLE = "DATA_UNREADABLE";
const tx = (id: string) => ({ id, amount: 10, currency: "USD", bucket: "WANTS", description: id, date: "2026-12-10", updatedAt: "2026-12-10T12:00:00.000Z" }) as StoredTransaction;
const account = (over: object = {}) => ({ ...DEFAULT_DATA, income: 3000, transactions: [tx("t1"), tx("t2")], ...over });
const put = async (record: unknown) => { const raw = await encryptJSON(JSON.stringify(record)); localStorage.setItem(KEY, raw); return raw; };
const kept = () => listKeptCopies("u1").map((c) => localStorage.getItem(c.key));

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  vi.resetModules();
  activateSessionKey(new Uint8Array(32).fill(7));
});
afterEach(() => { vi.restoreAllMocks(); });

const CASES: [string, unknown][] = [
  ["one broken entry, saved by this version", account({ transactions: [tx("t1"), null, tx("t2")] })],
  ["one broken entry, saved by an older version", account({ schemaVersion: 1, transactions: [tx("t1"), null] })],
  ["an entry that is text", account({ transactions: [tx("t1"), "t2"] })],
  ["a broken goal", account({ goals: [null] })],
  ["a broken account", account({ trackedBalances: [null] })],
  ["entries that aren't a list", account({ transactions: { t1: tx("t1") } })],
  ["entries missing where a list was", account({ transactions: null })],
  ["a list in place of the account", [1, 2]],
  ["fields that aren't ESSA's", { foo: 1 }],
];

describe("opening a record that can't be read", () => {
  it.each(CASES)("%s: refused, and the stored record isn't touched", async (_name, record) => {
    const raw = await put(record);
    await expect(loadData("u1")).rejects.toThrow(UNREADABLE);
    expect(localStorage.getItem(KEY)).toBe(raw);
  });

  it("text that isn't JSON: the same", async () => {
    localStorage.setItem(KEY, "{\"v\":1,\"iv\":\"abc");
    await expect(loadData("u1")).rejects.toThrow(UNREADABLE);
    expect(localStorage.getItem(KEY)).toBe("{\"v\":1,\"iv\":\"abc");
  });

  it("a record locked in a way this version doesn't know: the same", async () => {
    const raw = JSON.stringify({ v: 2, iv: "abc", ct: "def" });
    localStorage.setItem(KEY, raw);
    await expect(loadData("u1")).rejects.toThrow(UNREADABLE);
    expect(localStorage.getItem(KEY)).toBe(raw);
  });

  it("an account with nothing saved still opens empty", async () => {
    expect(await loadData("u1")).toEqual(DEFAULT_DATA);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("a new account's first save opens again", async () => {
    await saveData({ ...DEFAULT_DATA } as LocalFinancials, "u1");
    expect((await loadData("u1")).transactions).toEqual([]);
    expect(kept()).toEqual([]);
  });

  it("an older record that can be read is still brought up to this version and saved", async () => {
    await put(account({ schemaVersion: 1 }));
    expect((await loadData("u1")).transactions.map((t) => t.id)).toEqual(["t1", "t2"]);
    expect(JSON.parse(await decryptJSON(localStorage.getItem(KEY)!)).schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(kept()).toEqual([]);
  });
});

describe("replacing a record that can't be read", () => {
  it("a save that never read it keeps the original first, once", async () => {
    const raw = await put(account({ transactions: [null] }));
    const { saveData: save } = await import("./localData");
    await save(account() as LocalFinancials, "u1");
    expect(kept()).toEqual([raw]);
    expect((await loadData("u1")).transactions).toHaveLength(2);
  });

  it("a restore's own copy isn't kept twice", async () => {
    const raw = await put(account({ transactions: [null] }));
    const { saveData: save, keepUnreadableRecord: keep } = await import("./localData");
    expect(await keep("u1")).not.toBeNull();
    await save(account() as LocalFinancials, "u1");
    expect(kept()).toEqual([raw]);
  });

  it("the original can't be kept (storage full): nothing is replaced", async () => {
    const raw = await put(account({ transactions: [null] }));
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.startsWith("essa_unreadable_")) throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      return real.call(this, k, v);
    });
    const { saveData: save } = await import("./localData");
    await expect(save(account() as LocalFinancials, "u1")).rejects.toThrow("quota");
    expect(localStorage.getItem(KEY)).toBe(raw);
  });

  it("a restore after this tab had the account open works, and keeps the original", async () => {
    const { saveData: save, loadData: load, keepUnreadableRecord: keep } = await import("./localData");
    await save(account() as LocalFinancials, "u1");
    await load("u1");
    const raw = await put(account({ transactions: [null] })); // written by another tab
    await keep("u1");
    await save(account({ income: 4200 }) as LocalFinancials, "u1");
    expect((await load("u1")).income).toBe(4200);
    expect(kept()).toEqual([raw]);
  });
});

describe("a second tab", () => {
  it("this tab's save doesn't write over a record another tab left unreadable", async () => {
    const { saveData: save, loadData: load } = await import("./localData");
    await save(account() as LocalFinancials, "u1");
    const mine = await load("u1");
    for (const broken of [account({ transactions: [null] }), [1, 2]]) {
      const raw = await put(broken);
      await expect(save({ ...mine, income: 1 }, "u1")).rejects.toThrow(UNREADABLE);
      expect(localStorage.getItem(KEY)).toBe(raw);
    }
  });

  it("the screen isn't handed a copy that can't be read", async () => {
    const seen = vi.fn();
    const stop = watchStoredCopy("u1", seen);
    const raw = await put([1, 2]);
    window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: raw }));
    await new Promise((r) => setTimeout(r, 20));
    stop();
    expect(seen).not.toHaveBeenCalled();
  });
});

it("a copy ESSA couldn't open again is never written over a good one", async () => {
  await saveData(account() as LocalFinancials, "u1");
  const raw = localStorage.getItem(KEY);
  await expect(saveData(account({ transactions: [tx("t1"), null] }) as unknown as LocalFinancials, "u1")).rejects.toThrow(UNREADABLE);
  expect(localStorage.getItem(KEY)).toBe(raw);
});

it("keepUnreadableRecord keeps a record that opens but can't be read", async () => {
  const raw = await put(account({ transactions: [null] }));
  const key = await keepUnreadableRecord("u1", new Date("2026-12-25T21:00:00.000Z"));
  expect(key).toBe("essa_unreadable_u1_2026-12-25T21:00:00.000Z");
  expect(localStorage.getItem(key!)).toBe(raw);
});
