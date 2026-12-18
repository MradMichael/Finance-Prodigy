// Two signed-in tabs (or the installed app beside a browser tab) share one stored copy of the account. Each tab
// saved its whole in-memory copy, so a tab opened earlier wrote its older copy over what another tab had added since
// (laptop deep dive DD-04, 18 Dec 2026). Here each "tab" is its own instance of lib/localData (vi.resetModules), on
// one localStorage and one session key, as two tabs of one browser are.
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { LocalFinancials, StoredTransaction } from "./localData";
import { activateSessionKey, decryptJSON } from "./crypto";

type Tab = typeof import("./localData");
const USER = "u1";
const KEY = `essa_data_${USER}`;

async function openTab(): Promise<Tab> {
  vi.resetModules();
  return await import("./localData");
}

const tx = (id: string, amount = 10): StoredTransaction => ({
  id, amount, currency: "USD", bucket: "WANTS", category: "dining", description: id, date: "2026-12-10",
  paymentMethod: "cash", updatedAt: "2026-12-10T12:00:00.000Z",
} as StoredTransaction);

async function stored(): Promise<LocalFinancials> {
  const raw = localStorage.getItem(KEY);
  if (!raw) throw new Error("nothing stored");
  return JSON.parse(await decryptJSON(raw)) as LocalFinancials;
}
const ids = (d: LocalFinancials) => (d.transactions ?? []).map((t) => t.id).sort();

let first: LocalFinancials;

beforeEach(async () => {
  localStorage.clear(); sessionStorage.clear();
  activateSessionKey(new Uint8Array(32).fill(7));
  const setup = await openTab();
  first = { ...setup.DEFAULT_DATA, income: 2000, transactions: [tx("t0")] } as LocalFinancials;
  await setup.saveData(first, USER);
});

describe("a save keeps what another tab saved since this tab read the copy", () => {
  it("each tab adds an entry: both entries stay", async () => {
    const a = await openTab(); const aCopy = await a.loadData(USER);
    const b = await openTab(); const bCopy = await b.loadData(USER);
    await b.saveData({ ...bCopy, transactions: [...bCopy.transactions, tx("from-b")] }, USER);
    await a.saveData({ ...aCopy, transactions: [...aCopy.transactions, tx("from-a")] }, USER);
    expect(ids(await stored())).toEqual(["from-a", "from-b", "t0"]);
  });

  it("another tab changed the income: a save here of something else keeps that income", async () => {
    const a = await openTab(); const aCopy = await a.loadData(USER);
    const b = await openTab(); const bCopy = await b.loadData(USER);
    await b.saveData({ ...bCopy, income: 2600, settingsUpdatedAt: { ...(bCopy.settingsUpdatedAt ?? {}), income: "2026-12-18T10:00:00.000Z" } }, USER);
    await a.saveData({ ...aCopy, transactions: [...aCopy.transactions, tx("from-a")] }, USER);
    const now = await stored();
    expect(now.income).toBe(2600);
    expect(ids(now)).toEqual(["from-a", "t0"]);
  });

  it("another tab turned backup on: a save here keeps that choice", async () => {
    const a = await openTab(); const aCopy = await a.loadData(USER);
    const b = await openTab(); const bCopy = await b.loadData(USER);
    const choice = { enabled: true, decidedAt: "2026-12-18T10:00:00.000Z" };
    await b.saveData({ ...bCopy, syncChoice: choice }, USER);
    await a.saveData({ ...aCopy, transactions: [...aCopy.transactions, tx("from-a")] }, USER);
    expect((await stored()).syncChoice).toEqual(choice);
  });

  it("a second save built on this tab's older copy still keeps the other tab's entry", async () => {
    const a = await openTab(); const aCopy = await a.loadData(USER);
    const b = await openTab(); const bCopy = await b.loadData(USER);
    await b.saveData({ ...bCopy, transactions: [...bCopy.transactions, tx("from-b")] }, USER);
    const a1 = { ...aCopy, transactions: [...aCopy.transactions, tx("a1")] };
    await a.saveData(a1, USER);
    // The screen hasn't taken the combined copy yet: the next edit is built on a1.
    await a.saveData({ ...a1, transactions: [...a1.transactions, tx("a2")] }, USER);
    expect(ids(await stored())).toEqual(["a1", "a2", "from-b", "t0"]);
  });

  it("a tab that read the copy late still keeps the entry added since its first read", async () => {
    const a = await openTab(); const aCopy = await a.loadData(USER);
    const b = await openTab(); const bCopy = await b.loadData(USER);
    await b.saveData({ ...bCopy, transactions: [...bCopy.transactions, tx("from-b")] }, USER);
    await a.loadData(USER); // read for something else (a check), not taken by the screen
    await a.saveData({ ...aCopy, transactions: [...aCopy.transactions, tx("from-a")] }, USER);
    expect(ids(await stored())).toEqual(["from-a", "from-b", "t0"]);
  });
});

describe("a tab alone saves exactly what it was given", () => {
  it("a removal in the only open tab stays removed", async () => {
    const a = await openTab(); const aCopy = await a.loadData(USER);
    await a.saveData({ ...aCopy, transactions: [...aCopy.transactions, tx("t1")] }, USER);
    await a.saveData({ ...aCopy, income: 1800, transactions: [tx("t0")] }, USER);
    const now = await stored();
    expect(ids(now)).toEqual(["t0"]);
    expect(now.income).toBe(1800);
  });
});

describe("a copy written by a newer ESSA in another tab", () => {
  it("isn't written over: the save is refused and says why", async () => {
    const a = await openTab(); const aCopy = await a.loadData(USER);
    const newer = JSON.stringify({ ...aCopy, schemaVersion: a.CURRENT_SCHEMA_VERSION + 1, transactions: [tx("newer")] });
    const { encryptJSON } = await import("./crypto");
    localStorage.setItem(KEY, await encryptJSON(newer));
    const before = localStorage.getItem(KEY);
    const err = await a.saveData({ ...aCopy, income: 1 }, USER).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(a.saveFailureKind(err)).toBe("newer-elsewhere");
    expect(a.SAVE_FAILURE_REASON["newer-elsewhere"]).toMatch(/reload/i);
    expect(localStorage.getItem(KEY)).toBe(before);
  });
});

describe("the screen hears of a newer copy", () => {
  it("another tab's save reaches this tab's watcher as the copy it stored", async () => {
    const a = await openTab(); await a.loadData(USER);
    const seen: LocalFinancials[] = [];
    const stop = a.watchStoredCopy(USER, (d) => { seen.push(d); });
    const b = await openTab(); const bCopy = await b.loadData(USER);
    const oldValue = localStorage.getItem(KEY);
    await b.saveData({ ...bCopy, transactions: [...bCopy.transactions, tx("from-b")] }, USER);
    window.dispatchEvent(new StorageEvent("storage", { key: KEY, oldValue, newValue: localStorage.getItem(KEY), storageArea: localStorage }));
    await vi.waitFor(() => expect(seen.length).toBe(1));
    expect(ids(seen[0])).toEqual(["from-b", "t0"]);
    stop();
  });

  it("another account's key, or this tab's own copy, is not news", async () => {
    const a = await openTab(); const aCopy = await a.loadData(USER);
    const seen: LocalFinancials[] = [];
    const stop = a.watchStoredCopy(USER, (d) => { seen.push(d); });
    await a.saveData({ ...aCopy, income: 2100 }, USER);
    window.dispatchEvent(new StorageEvent("storage", { key: "essa_data_someone_else", newValue: localStorage.getItem(KEY), storageArea: localStorage }));
    window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: localStorage.getItem(KEY), storageArea: localStorage }));
    await new Promise((r) => setTimeout(r, 30));
    expect(seen).toEqual([]);
    stop();
  });

  it("a save here that took in another tab's changes hands the combined copy to the watcher", async () => {
    const a = await openTab(); const aCopy = await a.loadData(USER);
    const b = await openTab(); const bCopy = await b.loadData(USER);
    await b.saveData({ ...bCopy, transactions: [...bCopy.transactions, tx("from-b")] }, USER);
    const seen: LocalFinancials[] = [];
    const stop = a.watchStoredCopy(USER, (d) => { seen.push(d); });
    await a.saveData({ ...aCopy, transactions: [...aCopy.transactions, tx("from-a")] }, USER);
    await vi.waitFor(() => expect(seen.length).toBe(1));
    expect(ids(seen[0])).toEqual(["from-a", "from-b", "t0"]);
    stop();
  });

  it("a save with nothing to take in tells the watcher nothing", async () => {
    const a = await openTab(); const aCopy = await a.loadData(USER);
    const seen: LocalFinancials[] = [];
    const stop = a.watchStoredCopy(USER, (d) => { seen.push(d); });
    await a.saveData({ ...aCopy, income: 2100 }, USER);
    await new Promise((r) => setTimeout(r, 30));
    expect(seen).toEqual([]);
    stop();
  });
});
