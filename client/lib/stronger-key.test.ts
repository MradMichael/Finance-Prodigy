// docs/plans/older-data-keys.md, part 3: Profile's button, on this device, with the server's answers made up. Against the
// real server: server/test/data-key-devices.test.ts.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { signUp, signIn, signOut, strengthenDataKey, recoverAccount, confirmRecoveryCodeSaved, deleteAccount } from "./auth";
import { setDeviceUnlockPluginForTests, turnOnDeviceUnlock, deviceUnlockAccount, type UnlockPlugin } from "./deviceUnlock";
import { saveData, loadData, DEFAULT_DATA } from "./localData";
import { strongerKeyNeed } from "./dataKey";
import { STRONGER_KEY } from "./strongerKeyMessages";
import { REGENERATE } from "./recoveryMessages";
import { makeOlder, readRow, putRow, keyInThisTab } from "./olderAccount.fixture";

const EMAIL = "maya@example.test", PW = "correct horse battery", NEW = "a much newer password";
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const NO_COPY = answer(404, { error: "No sync data found for this account." });
let reply: (path: string) => Response | Promise<Response>;
const sent: string[] = [];
let id = "", code = "";
const income = async () => (await loadData(id)).income;

beforeEach(async () => {
  localStorage.clear(); sessionStorage.clear(); sent.length = 0;
  reply = (path) => (path.endsWith("/pull") ? NO_COPY.clone() : answer(404, { code: "no_copy", error: "No backup found for this account." }));
  vi.stubGlobal("fetch", async (url: string) => { sent.push(String(url)); return reply(String(url)); });
  await signUp(EMAIL, "Maya", PW);
  await signIn(EMAIL, PW);
  id = readRow(EMAIL).id;
  await saveData({ ...DEFAULT_DATA, income: 3456.78 }, id);
  ({ recoveryCode: code } = await makeOlder(EMAIL, PW, keyInThisTab()));
  await signIn(EMAIL, PW);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); setDeviceUnlockPluginForTests(null); });

it("no backup: the key is replaced, and only the new code opens the account", async () => {
  expect(strongerKeyNeed(id)).toBe("key");
  const r = await strengthenDataKey(id, PW);
  expect(r).toMatchObject({ ok: true, replaced: true, fingerprintOff: false });
  if (!r.ok) return;
  expect(await income()).toBe(3456.78);
  await saveData({ ...DEFAULT_DATA, income: 4000 }, id);
  signOut();
  expect((await recoverAccount(EMAIL, code, NEW)).ok).toBe(false);
  expect((await recoverAccount(EMAIL, r.recoveryCode!, NEW)).ok).toBe(true);
  expect(await income()).toBe(4000);
});

it("a new code still to save is asked about until it's confirmed; asked again, only the code changes", async () => {
  await strengthenDataKey(id, PW);
  expect(strongerKeyNeed(id)).toBe("code"); // the app closed before Continue
  const { dataKeyId } = readRow(EMAIL);
  const again = await strengthenDataKey(id, PW);
  expect(again).toMatchObject({ ok: true, replaced: false });
  expect(readRow(EMAIL).dataKeyId).toBe(dataKeyId);
  await confirmRecoveryCodeSaved();
  expect(strongerKeyNeed(id)).toBeNull();
  signOut();
  if (again.ok) expect((await recoverAccount(EMAIL, again.recoveryCode!, NEW)).ok).toBe(true);
  expect(strongerKeyNeed(id)).toBeNull();
});

describe("nothing changes", () => {
  let before: string;
  beforeEach(() => { before = JSON.stringify(readRow(EMAIL)); });
  const unchanged = () => { expect(JSON.stringify(readRow(EMAIL))).toBe(before); expect(strongerKeyNeed(id)).toBe("key"); };

  it("with a wrong password, and the server isn't asked", async () => {
    sent.length = 0;
    expect(await strengthenDataKey(id, "not the password")).toEqual({ ok: false, error: STRONGER_KEY.wrongPassword });
    expect(sent).toEqual([]);
    unchanged();
  });

  it("offline: a new code can't be made for the backup", async () => {
    reply = () => { throw new TypeError("Failed to fetch"); };
    expect(await strengthenDataKey(id, PW)).toEqual({ ok: false, error: REGENERATE.unreachable });
    unchanged();
    expect(await income()).toBe(3456.78);
  });

  it("when the backup has a newer password", async () => {
    reply = () => answer(401, { code: "credentials_refused", error: "Invalid sync credentials for this account." });
    expect(await strengthenDataKey(id, PW)).toEqual({ ok: false, error: REGENERATE.newerPassword });
    unchanged();
  });

  it("signed out", async () => {
    signOut();
    expect(await strengthenDataKey(id, PW)).toEqual({ ok: false, error: STRONGER_KEY.locked });
    unchanged();
  });
});

it("storage refuses the move: the new code works, the data and its key are as they were, and it's still offered", async () => {
  const set = Storage.prototype.setItem;
  const raw = localStorage.getItem(`essa_data_${id}`);
  const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
    if (k.startsWith("essa_data_")) throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    set.call(this, k, v);
  });
  const r = await strengthenDataKey(id, PW);
  full.mockRestore();
  expect(r).toMatchObject({ ok: true, replaced: false });
  expect(localStorage.getItem(`essa_data_${id}`)).toBe(raw);
  await confirmRecoveryCodeSaved();
  expect(strongerKeyNeed(id)).toBe("key");
  signOut();
  if (r.ok) expect((await recoverAccount(EMAIL, r.recoveryCode!, NEW)).ok).toBe(true);
  expect(await income()).toBe(3456.78);
});

it("fingerprint unlock goes off, and it says so", async () => {
  vi.stubEnv("NEXT_PUBLIC_ESSA_TARGET", "app");
  vi.stubEnv("NEXT_PUBLIC_ESSA_API_BASE", "https://api.example.test");
  setDeviceUnlockPluginForTests({ isAvailable: async () => ({ isAvailable: true }), setData: async () => {}, getSecureData: async () => ({ value: "" }), deleteData: async () => {} } as unknown as UnlockPlugin);
  expect((await turnOnDeviceUnlock()).ok).toBe(true);
  expect(await strengthenDataKey(id, PW)).toMatchObject({ ok: true, replaced: true, fingerprintOff: true });
  expect(deviceUnlockAccount()).toBeNull();
});

it("an account with a random key is offered nothing, and one that has never signed in since isn't either (its sign-in does it)", async () => {
  putRow({ ...readRow(EMAIL), createdAt: "2026-09-01T00:00:00.000Z" });
  expect(strongerKeyNeed(id)).toBeNull();
  const { wrappedDekPassword: _none, ...row } = readRow(EMAIL);
  putRow({ ...row, createdAt: "2026-06-15T00:00:00.000Z" });
  expect(strongerKeyNeed(id)).toBeNull();
});

it("Delete account forgets that the note was put off", async () => {
  localStorage.setItem(`essa_stronger_key_later_${id}`, "key|2026-12-31T00:00:00.000Z");
  await deleteAccount(id);
  expect(Object.keys(localStorage).filter((k) => k.includes(id))).toEqual([]);
});
