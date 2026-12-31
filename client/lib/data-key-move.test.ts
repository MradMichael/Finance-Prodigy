// docs/plans/older-data-keys.md, part 2: the data key made from the password is replaced where a recovery code is being
// made anyway: the first sign-in of an account that never had one, and a password reset on the device.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { signUp, signIn, signOut, recoverAccount, openKeptCopy, getRecoveryTokenForSync, restartDeviceFromServer, updateDevicePassword, changePassword } from "./auth";
import { openWithDek, sealWithDek, toB64, unwrapWithPassword, unwrapWithRecoveryCode, deriveRecoveryToken, encryptJSON } from "./crypto";
import { saveData, loadData, listKeptCopies, forgetTabView, DEFAULT_DATA } from "./localData";
import { keyMayBeFromPassword } from "./dataKey";
import { keyFromPassword, makeOlder, readRow, putRow, lockedItems, keyInThisTab } from "./olderAccount.fixture";
import { saveSeen, loadSeen } from "./syncSeen";
import { takeUnseenClashes } from "./clashNotice";
import { restoreAppStorage, installAppStorageMirror, appStorageSettled, setAppStoragePluginForTests } from "./appStorage";

const EMAIL = "maya@example.test", PW = "correct horse battery", NEW = "a much newer password";
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const must = async <T extends { ok: boolean }>(p: Promise<T>): Promise<Extract<T, { ok: true }>> => { const r = await p; if (!r.ok) throw new Error("refused: " + (r as { error?: string }).error); return r as Extract<T, { ok: true }>; };
const data = (income: number) => ({ ...DEFAULT_DATA, income });
let id = "", oldDek: Uint8Array, code = "";

beforeEach(async () => {
  localStorage.clear(); sessionStorage.clear();
  vi.stubGlobal("fetch", async (url: string) => (String(url).endsWith("/pull") ? answer(200, { ok: false, notFound: true }) : answer(404, { code: "no_copy", error: "No backup found for this account." })));
  await must(signUp(EMAIL, "Maya", PW));
  await must(signIn(EMAIL, PW));
  id = readRow(EMAIL).id;
  await saveData(data(3456.78), id);
  await saveSeen(id, data(3456.78));
  await takeUnseenClashes(id, data(3456.78), undefined, { firstSync: true });
  ({ dek: oldDek, recoveryCode: code } = await makeOlder(EMAIL, PW, keyInThisTab()));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

/** Nothing on this device opens with a key made from any of these passwords; everything opens with the account's own. */
async function onlyTheNewKey(password: string, before: string[] = [PW, NEW]): Promise<void> {
  const row = readRow(EMAIL);
  expect(row).not.toHaveProperty("nextDataKey");
  expect(row.dataKeyId).toMatch(/^[0-9a-f-]{36}$/);
  const dek = (await unwrapWithPassword(password, id, row.wrappedDekPassword!))!;
  const old = await Promise.all(before.map((p) => keyFromPassword(p, id)));
  expect(old.map(toB64)).not.toContain(toB64(dek));
  const items = [...lockedItems(id), ["the recovery token", row.recoveryTokenEnc!] as [string, string]];
  expect(items.length).toBeGreaterThanOrEqual(4);
  for (const [key, raw] of items) {
    expect([key, await openWithDek(dek, raw) !== null]).toEqual([key, true]);
    for (const k of [...old, oldDek]) expect([key, await openWithDek(k, raw)]).toEqual([key, null]);
  }
  expect(localStorage.getItem("essa_users_v1")).not.toContain(toB64(dek));
}
const income = async () => (await loadData(id)).income;

describe("a password reset with the recovery code", () => {
  it("leaves nothing the old password's key opens; the data stays, in this session and the next", async () => {
    const { newRecoveryCode } = await must(recoverAccount(EMAIL, code, NEW));
    await onlyTheNewKey(NEW);
    expect(await income()).toBe(3456.78);
    expect(await loadSeen(id)).not.toBeNull();
    await saveData(data(4000), id);
    signOut();
    expect((await signIn(EMAIL, PW)).ok).toBe(false);
    await must(signIn(EMAIL, NEW));
    expect(await income()).toBe(4000);
    signOut();
    await must(recoverAccount(EMAIL, newRecoveryCode, "yet another password"));
    expect(await income()).toBe(4000);
  });

  it("the new code's own token is the one kept for the backup", async () => {
    const { newRecoveryCode } = await must(recoverAccount(EMAIL, code, NEW));
    expect(await getRecoveryTokenForSync(EMAIL)).toBe(await deriveRecoveryToken(newRecoveryCode, EMAIL));
  });

  it("once: the next reset keeps the random key", async () => {
    const { newRecoveryCode } = await must(recoverAccount(EMAIL, code, NEW));
    const { dataKeyId } = readRow(EMAIL);
    const key = toB64(keyInThisTab());
    await must(recoverAccount(EMAIL, newRecoveryCode, "yet another password"));
    expect(readRow(EMAIL).dataKeyId).toBe(dataKeyId);
    expect(toB64(keyInThisTab())).toBe(key);
  });

  it("an account made since keeps its key: it was random from the start", async () => {
    putRow({ ...readRow(EMAIL), createdAt: "2026-09-01T00:00:00.000Z" });
    await must(recoverAccount(EMAIL, code, NEW));
    expect(readRow(EMAIL)).not.toHaveProperty("dataKeyId");
    expect(toB64(keyInThisTab())).toBe(toB64(oldDek));
  });

  it("a wrong code changes nothing", async () => {
    const before = localStorage.getItem("essa_users_v1");
    expect((await recoverAccount(EMAIL, "AAAA-BBBB-CCCC-DDDD", NEW)).ok).toBe(false);
    expect(localStorage.getItem("essa_users_v1")).toBe(before);
  });
});

it("the first sign-in of an account that never had a recovery code: the code it shows opens the new key", async () => {
  const { wrappedDekPassword: _p, wrappedDekRecovery: _r, recoveryTokenEnc: _t, ...row } = readRow(EMAIL);
  putRow(row);
  const { recoveryCode } = await must(signIn(EMAIL, PW));
  await onlyTheNewKey(PW, [PW]);
  expect(await income()).toBe(3456.78);
  expect(await unwrapWithRecoveryCode(recoveryCode!, id, readRow(EMAIL).wrappedDekRecovery!)).not.toBeNull();
  expect(await getRecoveryTokenForSync(EMAIL)).toBe(await deriveRecoveryToken(recoveryCode!, EMAIL));
  signOut();
  expect((await must(signIn(EMAIL, PW))).recoveryCode).toBeUndefined();
  signOut();
  await must(recoverAccount(EMAIL, recoveryCode!, NEW));
  expect(await income()).toBe(3456.78);
});

describe("storage", () => {
  /** Every write to this device's storage, stopped for good after `n` of them, as if the app were closed there. */
  function closeAfter(n: number): () => number {
    const set = Storage.prototype.setItem, remove = Storage.prototype.removeItem;
    let writes = 0;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) { if (this !== localStorage || writes++ < n) set.call(this, k, v); });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(function (this: Storage, k: string) { if (this !== localStorage || writes++ < n) remove.call(this, k); });
    return () => writes;
  }

  it("closed after any one of its writes: the new password or the old one opens the data, and nothing is lost", async () => {
    const start = Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)!] as const);
    const reset = () => { localStorage.clear(); sessionStorage.clear(); for (const [k, v] of start) localStorage.setItem(k, v); };
    const count = closeAfter(Infinity);
    await must(recoverAccount(EMAIL, code, NEW));
    const total = count();
    vi.restoreAllMocks();
    expect(total).toBeGreaterThan(6);
    let finishedLater = 0;
    for (let n = 0; n <= total; n++) {
      reset();
      closeAfter(n);
      await recoverAccount(EMAIL, code, NEW).catch(() => null);
      vi.restoreAllMocks();
      sessionStorage.clear();
      forgetTabView(id); // the app opens again: a new page remembers nothing
      const halfway = !!readRow(EMAIL).nextDataKey;
      const opened = (await signIn(EMAIL, NEW)).ok || (await signIn(EMAIL, PW)).ok;
      expect([n, opened]).toEqual([n, true]);
      expect([n, await income()]).toEqual([n, 3456.78]);
      expect(readRow(EMAIL)).not.toHaveProperty("nextDataKey");
      if (halfway && readRow(EMAIL).dataKeyId) finishedLater++;
      await saveData(data(4000), id);
      sessionStorage.clear();
      expect((await signIn(EMAIL, NEW)).ok || (await signIn(EMAIL, PW)).ok).toBe(true);
      expect(await income()).toBe(4000);
    }
    expect(finishedLater).toBeGreaterThan(0);
  }, 60_000);

  it.each(["essa_data_", "essa_users_v1", "essa_seen_"])("full when %s is written: the data opens, now and at the next sign-in", async (which) => {
    const set = Storage.prototype.setItem;
    let reset = 0;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      // The reset itself writes the row once before the key is replaced.
      if (k.startsWith(which) && (which !== "essa_users_v1" || ++reset > 1)) throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      set.call(this, k, v);
    });
    await must(recoverAccount(EMAIL, code, NEW));
    expect(await income()).toBe(3456.78);
    vi.restoreAllMocks();
    await saveData(data(4000), id);
    signOut();
    await must(signIn(EMAIL, NEW));
    expect(await income()).toBe(4000);
    expect(readRow(EMAIL)).not.toHaveProperty("nextDataKey");
  });

  it("another tab saves while the new locks are being made: its change is in the data that's kept", async () => {
    const decrypt = crypto.subtle.decrypt.bind(crypto.subtle);
    const theirs = await sealWithDek(oldDek, JSON.stringify(data(5000)));
    let calls = 0;
    const raw = localStorage.getItem(`essa_data_${id}`)!;
    vi.spyOn(crypto.subtle, "decrypt").mockImplementation((async (...a: Parameters<typeof decrypt>) => {
      if (readRow(EMAIL).nextDataKey && calls++ === 0 && localStorage.getItem(`essa_data_${id}`) === raw) localStorage.setItem(`essa_data_${id}`, theirs);
      return decrypt(...a);
    }) as typeof crypto.subtle.decrypt);
    await must(recoverAccount(EMAIL, code, NEW));
    expect(calls).toBeGreaterThan(0);
    expect(await income()).toBe(5000);
    await onlyTheNewKey(NEW);
  });

  it("data that can't be opened stays as it is, and so does its key", async () => {
    const broken = await sealWithDek(new Uint8Array(32).fill(9), "{}");
    localStorage.setItem(`essa_data_${id}`, broken);
    await must(recoverAccount(EMAIL, code, NEW));
    expect(localStorage.getItem(`essa_data_${id}`)).toBe(broken);
    expect(readRow(EMAIL)).not.toHaveProperty("nextDataKey");
    expect(readRow(EMAIL)).not.toHaveProperty("dataKeyId");
  });

  it("an account with nothing saved yet", async () => {
    localStorage.removeItem(`essa_data_${id}`);
    await must(recoverAccount(EMAIL, code, NEW));
    signOut();
    await must(signIn(EMAIL, NEW));
    await saveData(data(10), id);
    expect(await income()).toBe(10);
  });
});

it("a kept copy the old key locked still opens with the password of its time, after the reset and one more change", async () => {
  const key = `essa_unreadable_${id}_2026-10-15T08:30:00.000Z`;
  localStorage.setItem(key, await sealWithDek(oldDek, JSON.stringify(data(77))));
  putRow({ ...readRow(EMAIL) });
  await must(recoverAccount(EMAIL, code, NEW));
  await must(changePassword(id, NEW, "yet another password"));
  expect(listKeptCopies(id)).toHaveLength(1);
  expect(JSON.parse((await openKeptCopy(id, key, NEW))!)).toMatchObject({ income: 77 });
  expect(JSON.parse((await openKeptCopy(id, key, PW))!)).toMatchObject({ income: 77 });
});

it("the phone app's own copy: what it puts back after the page's storage is lost opens too", async () => {
  vi.stubEnv("NEXT_PUBLIC_ESSA_TARGET", "app");
  vi.stubEnv("NEXT_PUBLIC_ESSA_API_BASE", "https://api.example.test");
  const app = new Map<string, string>();
  setAppStoragePluginForTests({ get: async ({ key }) => ({ value: app.get(key) ?? null }), set: async ({ key, value }) => { app.set(key, value); }, remove: async ({ key }) => { app.delete(key); }, keys: async () => ({ keys: [...app.keys()] }) });
  await restoreAppStorage();
  const undo = installAppStorageMirror();
  await must(recoverAccount(EMAIL, code, NEW));
  await appStorageSettled();
  undo();
  localStorage.clear(); sessionStorage.clear();
  await restoreAppStorage();
  setAppStoragePluginForTests(null);
  await must(signIn(EMAIL, NEW));
  expect(await income()).toBe(3456.78);
  await onlyTheNewKey(NEW);
});

describe("which accounts", () => {
  it("made before random keys, by the row's own date; one with an unreadable date counts", () => {
    expect(keyMayBeFromPassword({ createdAt: "2026-06-13T10:00:00.000Z" })).toBe(true);
    expect(keyMayBeFromPassword({ createdAt: "2026-07-10T23:59:59.000Z" })).toBe(true);
    expect(keyMayBeFromPassword({ createdAt: "2026-07-11T00:00:00.000Z" })).toBe(false);
    expect(keyMayBeFromPassword({ createdAt: "2026-06-13T10:00:00.000Z", dataKeyId: "k" })).toBe(false);
    expect(keyMayBeFromPassword({ createdAt: "?" })).toBe(true);
  });

  it("a device that started again from the backup has a random key, whatever its date", async () => {
    vi.stubGlobal("fetch", async () => answer(200, { ok: true, data: data(1), syncedAt: "2026-12-30T10:00:00.000Z", hasRecoveryCode: true }));
    await must(restartDeviceFromServer(EMAIL, NEW));
    expect(keyMayBeFromPassword(readRow(EMAIL))).toBe(false);
    expect(await income()).toBe(1);
  });

  it("one brought up to date with a new password still has its old key", async () => {
    vi.stubGlobal("fetch", async () => answer(200, { ok: true, data: data(1), syncedAt: "2026-12-30T10:00:00.000Z", hasRecoveryCode: true }));
    await must(updateDevicePassword(EMAIL, NEW, PW));
    expect(keyMayBeFromPassword(readRow(EMAIL))).toBe(true);
    expect(await income()).toBe(3456.78);
  });
});

it("this tab's next save after the move isn't taken for another tab's", async () => {
  await must(signIn(EMAIL, PW));
  await loadData(id);
  await must(recoverAccount(EMAIL, code, NEW));
  const spy = vi.fn();
  const { watchStoredCopy } = await import("./localData");
  const stop = watchStoredCopy(id, spy);
  await saveData(data(4000), id);
  stop();
  expect(spy).not.toHaveBeenCalled();
  expect(await income()).toBe(4000);
  expect(typeof (await encryptJSON("{}"))).toBe("string");
});
