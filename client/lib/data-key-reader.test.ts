// docs/plans/older-data-keys.md, part 1: an account whose data key was replaced, and one whose replacement was cut short.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { signUp, signIn, signOut, changePassword, recoverAccount, updateDevicePassword, restoreUnlockedSession, hasValidSession, openKeptCopy, restartDeviceFromServer, regenerateRecoveryCode, type StoredUser } from "./auth";
import { getSyncToken, openWithDek, sealWithDek, toB64, encryptJSON, getActiveDek } from "./crypto";
import { saveData, loadData, saveFailureKind, DEFAULT_DATA } from "./localData";
import { makeOlder, readRow, putRow, nextKeyFor, lockedItems, keyInThisTab } from "./olderAccount.fixture";
import { saveSeen, loadSeen } from "./syncSeen";
import { CHANGE_PASSWORD } from "./passwordMessages";
import { setDeviceUnlockPluginForTests, turnOnDeviceUnlock, unlockWithDevice, deviceUnlockAccount, DEVICE_UNLOCK, type UnlockPlugin } from "./deviceUnlock";

const EMAIL = "maya@example.test", PW = "correct horse battery", NEW = "a much newer password";
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
let reply: (path: string) => Response;

let id = "", oldDek: Uint8Array, code = "";
const must = async (p: Promise<{ ok: true } | { ok: false; error: string }>) => { const r = await p; if (!r.ok) throw new Error("refused: " + r.error); };
const data = (income: number) => ({ ...DEFAULT_DATA, income });

beforeEach(async () => {
  localStorage.clear(); sessionStorage.clear();
  reply = (path) => (path.endsWith("/pull") ? answer(200, { ok: false, notFound: true }) : answer(404, { code: "no_copy", error: "No backup found for this account." }));
  vi.stubGlobal("fetch", async (url: string) => reply(String(url)));
  await must(signUp(EMAIL, "Maya", PW));
  await must(signIn(EMAIL, PW));
  id = readRow(EMAIL).id;
  await saveData(data(3456.78), id);
  await saveSeen(id, data(3456.78));
  ({ dek: oldDek, recoveryCode: code } = await makeOlder(EMAIL, PW, keyInThisTab()));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setDeviceUnlockPluginForTests(null); });

/** The replacement stopped after `written` of the locked items, in the order it writes them (the data first). */
async function cutShort(written: number): Promise<Uint8Array> {
  const { next, newDek } = await nextKeyFor(readRow(EMAIL), oldDek, PW);
  putRow({ ...readRow(EMAIL), nextDataKey: next });
  const items = lockedItems(id).sort(([a]) => (a === `essa_data_${id}` ? -1 : 1));
  for (const [key, raw] of items.slice(0, written)) localStorage.setItem(key, await sealWithDek(newDek, (await openWithDek(oldDek, raw))!));
  return newDek;
}
async function replaced(): Promise<Uint8Array> {
  const newDek = await cutShort(99);
  await must(signIn(EMAIL, PW));
  signOut();
  return newDek;
}

describe("a replacement cut short", () => {
  it("before anything was written: the old key stays, and the row says nothing more of the new one", async () => {
    await cutShort(0);
    await must(signIn(EMAIL, PW));
    expect(toB64(keyInThisTab())).toBe(toB64(oldDek));
    expect((await loadData(id)).income).toBe(3456.78);
    expect(readRow(EMAIL)).not.toHaveProperty("nextDataKey");
    expect(readRow(EMAIL)).not.toHaveProperty("dataKeyId");
  });

  it.each([1, 2, 99])("after %s of the items: the password opens the data with the new key, and finishes it", async (written) => {
    const newDek = await cutShort(written);
    await must(signIn(EMAIL, PW));
    expect(toB64(keyInThisTab())).toBe(toB64(newDek));
    expect((await loadData(id)).income).toBe(3456.78);
    expect(await loadSeen(id)).not.toBeNull();
    const row = readRow(EMAIL);
    expect(row.dataKeyId).toBe("k1");
    expect(row).not.toHaveProperty("nextDataKey");
    expect(await openWithDek(newDek, row.recoveryTokenEnc!)).not.toBeNull();
    for (const [key, raw] of lockedItems(id)) expect([key, await openWithDek(newDek, raw) !== null]).toEqual([key, true]);
    signOut();
    await must(signIn(EMAIL, PW));
    expect((await loadData(id)).income).toBe(3456.78);
  });

  it.each([0, 99])("after %s of the items, a reset with the code the person holds opens the data", async (written) => {
    await cutShort(written);
    await must(recoverAccount(EMAIL, code, NEW));
    expect((await loadData(id)).income).toBe(3456.78);
    signOut();
    expect((await signIn(EMAIL, PW)).ok).toBe(false);
    await must(signIn(EMAIL, NEW));
    expect((await loadData(id)).income).toBe(3456.78);
    expect(readRow(EMAIL)).not.toHaveProperty("nextDataKey");
  });

  it("the password changed on another device in between: the previous one still brings this device up to date", async () => {
    await cutShort(99);
    reply = (path) => (path.endsWith("/pull") ? answer(200, { ok: true, data: data(1), syncedAt: "2026-12-30T10:00:00.000Z", hasRecoveryCode: true }) : answer(404, {}));
    await must(updateDevicePassword(EMAIL, NEW, PW));
    expect((await loadData(id)).income).toBe(3456.78);
    signOut();
    await must(signIn(EMAIL, NEW));
    expect((await loadData(id)).income).toBe(3456.78);
  });

  it("storage refuses the row: the data opens, the password can't be changed yet, and the next sign-in finishes it", async () => {
    await cutShort(99);
    const set = Storage.prototype.setItem;
    const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (k === "essa_users_v1") throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      set.call(this, k, v);
    });
    await must(signIn(EMAIL, PW));
    refuse.mockRestore();
    expect((await loadData(id)).income).toBe(3456.78);
    expect(await changePassword(id, PW, NEW)).toEqual({ ok: false, error: CHANGE_PASSWORD.locked });
    await saveData(data(4000), id);
    signOut();
    await must(signIn(EMAIL, PW));
    expect(readRow(EMAIL).dataKeyId).toBe("k1");
    expect((await loadData(id)).income).toBe(4000);
  });

  it("data neither key opens: nothing is dropped", async () => {
    await cutShort(99);
    localStorage.setItem(`essa_data_${id}`, await sealWithDek(new Uint8Array(32).fill(9), "{}"));
    await signIn(EMAIL, PW);
    expect(readRow(EMAIL)).toHaveProperty("nextDataKey");
    await expect(loadData(id)).rejects.toThrow("DECRYPT_FAILED");
  });

  it("the device starts again from the backup: the data it had stays openable with the password it was locked with", async () => {
    await cutShort(99);
    reply = (path) => (path.endsWith("/pull") ? answer(200, { ok: true, data: data(1), syncedAt: "2026-12-30T10:00:00.000Z", hasRecoveryCode: true }) : answer(404, {}));
    await must(restartDeviceFromServer(EMAIL, NEW));
    const copy = Object.keys(localStorage).find((k) => k.startsWith(`essa_unreadable_${id}_`) && !k.endsWith("_envelopes"))!;
    expect(JSON.parse((await openKeptCopy(id, copy, PW))!)).toMatchObject({ income: 3456.78 });
    expect(readRow(EMAIL)).not.toHaveProperty("nextDataKey");
    signOut();
    await must(signIn(EMAIL, NEW));
    expect((await loadData(id)).income).toBe(1);
  });
});

describe("another tab, still open with the key before", () => {
  let theirs: string;
  /** This tab opened with the old key and read the data; another tab then replaced the key and saved. */
  beforeEach(async () => {
    await must(signIn(EMAIL, PW));
    await loadData(id);
    const mine = Object.keys(sessionStorage).map((k) => [k, sessionStorage.getItem(k)!] as const);
    const session = localStorage.getItem("essa_session_v1")!;
    await replaced();
    await must(signIn(EMAIL, PW));
    localStorage.setItem(`essa_data_${id}`, theirs = await encryptJSON(JSON.stringify(data(5000))));
    sessionStorage.clear();
    for (const [k, v] of mine) sessionStorage.setItem(k, v);
    localStorage.setItem("essa_session_v1", session);
  });

  it("is signed out", () => {
    expect(hasValidSession()).toBe(false);
    expect(getActiveDek()).toBeNull();
  });

  it("writes nothing over the other's data, and its save says the session has ended", async () => {
    const err = await saveData(data(1), id).then(() => null, (e: unknown) => e);
    expect(saveFailureKind(err)).toBe("signed-out");
    expect(localStorage.getItem(`essa_data_${id}`)).toBe(theirs);
    await saveSeen(id, data(1));
    signOut();
    await must(signIn(EMAIL, PW));
    expect((await loadData(id)).income).toBe(5000);
    expect(await loadSeen(id)).not.toBeNull();
  });

  it("the same tab opened before this version, whose key says nothing of its account, is told apart too", () => {
    sessionStorage.removeItem("essa_ek_of_v1");
    expect(hasValidSession()).toBe(false);
  });

  it("another account signed in here meanwhile doesn't sign this tab out", async () => {
    sessionStorage.clear();
    await must(signUp("noor@example.test", "Noor", PW));
    await must(signIn("noor@example.test", PW));
    localStorage.setItem("essa_session_v1", JSON.stringify({ userId: id, email: EMAIL, name: "Maya" }));
    expect(getActiveDek()).not.toBeNull();
  });
});

describe("fingerprint unlock", () => {
  let saved: { userId: string; email: string; dek: string; syncToken: string };
  beforeEach(async () => {
    await must(signIn(EMAIL, PW));
    saved = { userId: id, email: EMAIL, dek: toB64(getActiveDek()!), syncToken: getSyncToken()! };
    signOut();
  });

  it("saved before the replacement: refused, and so is one saved while a replacement is unfinished", async () => {
    expect(restoreUnlockedSession(saved)).toBe(true);
    signOut();
    await cutShort(99);
    expect(restoreUnlockedSession(saved)).toBe(false);
    await must(signIn(EMAIL, PW));
    signOut();
    expect(restoreUnlockedSession(saved)).toBe(false);
    expect(sessionStorage.getItem("essa_ek_v1")).toBeNull();
  });

  it("turned on after it: opens the data; one from before says to use the password, and goes off", async () => {
    vi.stubEnv("NEXT_PUBLIC_ESSA_TARGET", "app");
    vi.stubEnv("NEXT_PUBLIC_ESSA_API_BASE", "https://api.example.test");
    let kept = "";
    setDeviceUnlockPluginForTests({ isAvailable: async () => ({ isAvailable: true }), setData: async (o: { value: string }) => { kept = o.value; }, getSecureData: async () => ({ value: kept }), deleteData: async () => {} } as unknown as UnlockPlugin);
    await must(signIn(EMAIL, PW));
    expect((await turnOnDeviceUnlock()).ok).toBe(true);
    signOut();
    await replaced();
    expect(await unlockWithDevice()).toEqual({ ok: false, error: DEVICE_UNLOCK.failed });
    expect(deviceUnlockAccount()).toBeNull();
    await must(signIn(EMAIL, PW));
    expect((await turnOnDeviceUnlock()).ok).toBe(true);
    signOut();
    expect(await unlockWithDevice()).toEqual({ ok: true });
    expect((await loadData(id)).income).toBe(3456.78);
  });
});

it("an account whose key was never replaced: sign-in writes nothing new to its row", async () => {
  await must(signIn(EMAIL, PW));
  const row: StoredUser = readRow(EMAIL);
  expect(row).not.toHaveProperty("nextDataKey");
  expect(row).not.toHaveProperty("dataKeyId");
  await must(changePassword(id, PW, NEW));
  expect((await loadData(id)).income).toBe(3456.78);
});

describe("another tab replaces the key while this one is waiting for the server", () => {
  /** The other tab's replacement, made in full while this tab's request is on its way. */
  function meanwhile(path: string, then: Response): { done: () => boolean } {
    let ran = false;
    vi.stubGlobal("fetch", async (url: string) => {
      if (!String(url).endsWith(path) || ran) return reply(String(url));
      ran = true;
      const { next, newDek } = await nextKeyFor(readRow(EMAIL), oldDek, PW);
      for (const [key, raw] of lockedItems(id)) localStorage.setItem(key, await sealWithDek(newDek, (await openWithDek(oldDek, raw))!));
      putRow({ ...readRow(EMAIL), dataKeyId: next.id, wrappedDekPassword: next.wrappedDekPassword, wrappedDekRecovery: next.wrappedDekRecovery, recoveryTokenEnc: next.recoveryTokenEnc });
      return then;
    });
    return { done: () => ran };
  }
  const stillOpens = async () => {
    sessionStorage.clear();
    await must(signIn(EMAIL, PW));
    expect((await loadData(id)).income).toBe(3456.78);
  };

  it("changing the password: its lock isn't written over the new key's", async () => {
    await must(signIn(EMAIL, PW));
    const t = meanwhile("/change-password", answer(200, { ok: true }));
    expect((await changePassword(id, PW, NEW)).ok).toBe(false);
    expect(t.done()).toBe(true);
    await stillOpens();
  });

  it("resetting it with the recovery code", async () => {
    const t = meanwhile("/relink", answer(200, { ok: true }));
    expect((await recoverAccount(EMAIL, code, NEW)).ok).toBe(false);
    expect(t.done()).toBe(true);
    await stillOpens();
  });

  it("bringing this device up to date", async () => {
    const t = meanwhile("/pull", answer(200, { ok: true, data: data(1), syncedAt: "2026-12-30T10:00:00.000Z", hasRecoveryCode: true }));
    expect((await updateDevicePassword(EMAIL, NEW, PW)).ok).toBe(false);
    expect(t.done()).toBe(true);
    await stillOpens();
  });

  it("making a new recovery code: the new key's own code lock stays", async () => {
    await must(signIn(EMAIL, PW));
    await loadData(id);
    const t = meanwhile("/pull", answer(404, { error: "No sync data found for this account." }));
    expect((await regenerateRecoveryCode(id)).ok).toBe(false);
    expect(t.done()).toBe(true);
    const lock = readRow(EMAIL).wrappedDekRecovery;
    await stillOpens();
    expect(readRow(EMAIL).wrappedDekRecovery).toEqual(lock);
  });
});
