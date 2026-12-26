// With backup on, a restored file is what you get: here, in the backup and on the other device
// (docs/plans/import-replaces-backup.md). Two devices run the app's own code against the real server app.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { Device, startServer } from "./support/twoDevices";
import { store } from "./support/fakePrisma";
import { restoreFileEverywhere } from "../../client/lib/restoreFile";
import { applyBackupChoice } from "../../client/lib/syncService";
import { forgetSyncBase } from "../../client/lib/syncBase";
import { settingsEdited, saveData, type LocalFinancials, type StoredTransaction, type TrackedBalance } from "../../client/lib/localData";
import { setBackupKdfIterationsForTests } from "../../client/lib/backupKey";

const EMAIL = "restores-a-file@example.com";
const PW = "correct horse battery";
const tx = (id: string, amount: number): StoredTransaction => ({
  id, amount, currency: "USD", bucket: "WANTS", category: "dining", description: id, date: "2026-12-20", paymentMethod: "cash",
  createdAt: "2026-12-20T10:00:00.000Z", updatedAt: "2026-12-20T10:00:00.000Z",
} as unknown as StoredTransaction);
const visa = (balance: number, day: string): TrackedBalance => ({
  id: "visa", name: "Visa", paymentMethod: "card", currency: "USD", startingBalance: balance, startingAt: `${day}T09:00:00.000Z`,
} as unknown as TrackedBalance);
const ids = (d: LocalFinancials) => d.transactions.filter((t) => t.deletedAt == null && t.purgedAt == null).map((t) => t.id).sort();
const visaIs = (d: LocalFinancials) => (d.trackedBalances[0] as unknown as { startingBalance: number }).startingBalance;

let server: { stop: () => Promise<void> };
beforeAll(async () => { setBackupKdfIterationsForTests(1_000); server = await startServer(); });
afterAll(async () => { setBackupKdfIterationsForTests(null); await server.stop(); });

let phone: Device, laptop: Device;
let file: string;
const add = (...t: StoredTransaction[]) => (d: LocalFinancials) => ({ ...d, transactions: [...t, ...d.transactions] });
const restore = (yes = true) => phone.as(async (ask) => {
  const current = await phone.data();
  return restoreFileEverywhere({ userId: phone.userId, email: EMAIL, current, choice: current, file: JSON.parse(file), ask: (text) => { ask(text); return yes; } });
});

/** Both devices hold "lunch". The phone exports a file, then adds an entry, checks the Visa balance and changes the income. */
beforeEach(async () => {
  store.userSync.clear();
  phone = new Device("phone", EMAIL); laptop = new Device("laptop", EMAIL);
  await phone.signUpAndBackUp(PW, (d) => ({ ...add(tx("lunch", 12))(d), income: 2000, trackedBalances: [visa(100, "2026-12-01")] }));
  await laptop.signInElsewhere(PW);
  file = JSON.stringify(await phone.data());
  await phone.edit((d) => ({ ...add(tx("shoes", 80))(d), income: 2500, ...settingsEdited(d, ["income"]), trackedBalances: [visa(454.5, "2026-12-25")] }));
  await phone.sync();
  await laptop.open();
  expect(ids(await laptop.data())).toEqual(["lunch", "shoes"]); // premise
}, 30_000);

describe("the person says yes", () => {
  it("the phone and the backup are the file, and opening ESSA brings nothing back", async () => {
    expect(await restore()).toMatchObject({ kind: "restored" });
    expect(phone.prompts.at(-1)).toMatch(/^Restore this file\? .*this device, in your backup and on your other devices/s);
    expect(phone.prompts.at(-1)).toContain("1 entry that isn't in the file will be removed.");
    for (let i = 0; i < 2; i++) {
      const here = await phone.data(), there = await phone.serverCopy();
      for (const d of [here, there]) { expect(ids(d)).toEqual(["lunch"]); expect(d.income).toBe(2000); expect(visaIs(d)).toBe(100); }
      expect(await phone.open()).toBe("");
    }
  }, 30_000);

  it("the laptop follows, and doesn't put the newer figures back", async () => {
    await restore();
    await laptop.open();
    await phone.open();
    for (const d of [await laptop.data(), await phone.data(), await phone.serverCopy()]) {
      expect(ids(d)).toEqual(["lunch"]); expect(d.income).toBe(2000); expect(visaIs(d)).toBe(100);
    }
  }, 30_000);

  it("an entry the laptop never sent isn't lost", async () => {
    await laptop.edit(add(tx("taxi", 9)));
    await restore();
    await laptop.open();
    await phone.open();
    expect(ids(await laptop.data())).toEqual(["lunch", "taxi"]);
    expect(ids(await phone.data())).toEqual(["lunch", "taxi"]);
  }, 30_000);

  it("an entry only the backup has is counted, then removed", async () => {
    await laptop.edit(add(tx("fuel", 30)));
    await laptop.sync();
    await restore();
    expect(phone.prompts.at(-1)).toContain("2 entries that aren't in the file will be removed.");
    expect(ids(await phone.serverCopy())).toEqual(["lunch"]);
  }, 30_000);
});

it("the person says no: nothing changes anywhere", async () => {
  const before = store.userSync.get(EMAIL)!.dataJson;
  expect(await restore(false)).toEqual({ kind: "cancelled" });
  expect(ids(await phone.data())).toEqual(["lunch", "shoes"]);
  expect(store.userSync.get(EMAIL)!.dataJson).toBe(before);
}, 30_000);

describe("the server can't be reached", () => {
  const cut = async <T,>(when: string, run: () => Promise<T>): Promise<T> => {
    const real = globalThis.fetch;
    globalThis.fetch = (async (u: RequestInfo | URL, i?: RequestInit) => { if (String(u).endsWith(when)) throw new TypeError("Failed to fetch"); return real(u, i); }) as typeof fetch;
    try { return await run(); } finally { globalThis.fetch = real; }
  };

  it("before the question: nothing is asked, nothing changes, and it says why", async () => {
    const r = await cut("/api/sync/pull", () => restore());
    expect(r).toMatchObject({ kind: "refused" });
    expect((r as { text: string }).text).toMatch(/Couldn't reach the server.*Nothing was changed.*turn backup off first/s);
    expect(phone.prompts).toEqual([]);
    expect(ids(await phone.data())).toEqual(["lunch", "shoes"]);
  }, 30_000);

  it("after the yes: the phone has the file, says the backup doesn't yet, and the next opening finishes it", async () => {
    const r = await cut("/api/sync/push", () => restore());
    expect(r).toMatchObject({ kind: "restored", notYet: expect.stringMatching(/Couldn't reach the server/) });
    expect(ids(await phone.data())).toEqual(["lunch"]);
    await phone.open();
    for (const d of [await phone.data(), await phone.serverCopy()]) { expect(ids(d)).toEqual(["lunch"]); expect(d.income).toBe(2000); expect(visaIs(d)).toBe(100); }
  }, 30_000);
});

it("restored with backup off, then backup turned on: the backup isn't replaced, the two are combined", async () => {
  await phone.as(async () => {
    const off = (await applyBackupChoice(EMAIL, await phone.data(), "off-keep")).data;
    await saveData({ ...JSON.parse(file), syncChoice: off.syncChoice }, phone.userId);
    forgetSyncBase(phone.userId);
    const { data, result } = await applyBackupChoice(EMAIL, await phone.data(), "on");
    expect(result).toMatchObject({ ok: false, conflict: true });
    await saveData(data, phone.userId);
  });
  expect(ids(await phone.serverCopy())).toEqual(["lunch", "shoes"]);
  await phone.open();
  expect(ids(await phone.data())).toEqual(["lunch", "shoes"]);
}, 30_000);
