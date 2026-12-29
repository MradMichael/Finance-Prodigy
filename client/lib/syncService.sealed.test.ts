// Encrypted server backup (owner, 23 Dec 2026: "Build it"; plan docs/plans/encrypted-backup.md): what uploads and
// downloads do with the sealed copy.
import { describe, it, expect, beforeEach, vi } from "vitest";
import { pushToServer, pullFromServer, relinkSync, sealAheadForServer, SEALED_ELSEWHERE_MESSAGE, CANNOT_OPEN_COPY } from "./syncService";
import { getSyncToken, activateSessionKey, strongTokenFor } from "./crypto";
import { getRecoveryTokenForSync } from "./auth";
import { storeBackupSecrets, backupKeyForUpload, sealCopy, isSealedCopy, forgetBackupKeys, adoptBackupKey, wrapBackupKey, deriveWrapKey } from "./backupKey";
import { isBackupSealedElsewhere, isSyncRefused } from "./syncRefused";
import { DEFAULT_DATA, type LocalFinancials } from "./localData";

vi.mock("./crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./crypto")>();
  return { ...actual, getSyncToken: vi.fn() };
});
let session: { userId: string; email: string; name: string } | null = null;
vi.mock("./auth", () => ({ getRecoveryTokenForSync: vi.fn(), getSession: () => session }));

const EMAIL = "maya@example.test";
const PW = "correct horse battery";
const DEK = new Uint8Array(32).fill(9);
const DATA: LocalFinancials = { ...DEFAULT_DATA, income: 3456.78, userName: "Maya Haddad" };
/** What DATA holds that must not be readable in an upload: each has a character base64 never has, so scrambled text can't spell it by chance. */
const SECRETS = ["3456.78", "Maya Haddad"];
/** The secrets a copy shows, as it's sent or with its base64 undone. */
const readableIn = (copy: { ct?: string }) => SECRETS.filter((s) => [JSON.stringify(copy), atob(copy.ct ?? "")].some((t) => t.includes(s)));

function fetchAnswering(status: number, body: unknown) {
  const spy = vi.fn().mockResolvedValue({ ok: status >= 200 && status < 300, status, json: async () => body });
  vi.stubGlobal("fetch", spy);
  return spy;
}
const sentData = (spy: ReturnType<typeof vi.fn>) => JSON.parse(spy.mock.calls[0][1].body).data;

async function signedInWithKeys() {
  session = { userId: "u1", email: EMAIL, name: "Maya" };
  activateSessionKey(DEK);
  sessionStorage.setItem("essa_st_v1", "token-abc");
  await strongTokenFor(EMAIL, "token-abc");
  await storeBackupSecrets("u1", DEK, EMAIL, { password: PW, recoveryCode: "K7QM-4XPZ-9RTL-2WJC" });
}

beforeEach(() => {
  session = null;
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.mocked(getSyncToken).mockReset().mockReturnValue("token-abc");
  vi.mocked(getRecoveryTokenForSync).mockReset().mockResolvedValue(undefined);
});

describe("an upload", () => {
  it("goes sealed once the device keeps the password's wrap key, with nothing of the data readable", async () => {
    await signedInWithKeys();
    const spy = fetchAnswering(200, { syncedAt: "2026-12-23T10:00:00.000Z" });
    expect((await pushToServer(EMAIL, DATA, { record: false })).ok).toBe(true);
    const sent = sentData(spy);
    expect(isSealedCopy(sent)).toBe(true);
    expect(readableIn(sent)).toEqual([]);
    expect(readableIn({ ...sent, ct: btoa(JSON.stringify({ income: DATA.income, userName: DATA.userName })) })).toEqual(SECRETS); // only encoded: found
  });

  it("goes as before on a device that keeps no backup keys, or only the password's", async () => {
    session = { userId: "u1", email: EMAIL, name: "Maya" };
    activateSessionKey(DEK);
    const spy = fetchAnswering(200, { syncedAt: "2026-12-23T10:00:00.000Z" });
    await pushToServer(EMAIL, DATA, { record: false });
    expect(sentData(spy).income).toBe(3456.78);
    await storeBackupSecrets("u1", DEK, EMAIL, { password: PW });
    const again = fetchAnswering(200, { syncedAt: "2026-12-23T10:00:00.000Z" });
    await pushToServer(EMAIL, DATA, { record: false });
    expect(sentData(again).income).toBe(3456.78);
  });

  it("refused over a sealed copy, stops sync here with its own sentence", async () => {
    session = { userId: "u1", email: EMAIL, name: "Maya" };
    fetchAnswering(409, { code: "sealed_copy", error: "server words" });
    const r = await pushToServer(EMAIL, DATA, { record: false });
    expect(r).toMatchObject({ ok: false, credentialsRefused: true, error: SEALED_ELSEWHERE_MESSAGE });
    expect(isBackupSealedElsewhere("u1")).toBe(true);
    expect(isSyncRefused("u1")).toBe(true);
  });

  it("as the page goes away, carries the copy sealed ahead, and isn't sent when none was", async () => {
    await signedInWithKeys();
    const none = fetchAnswering(200, { syncedAt: "2026-12-23T10:00:00.000Z" });
    expect(await pushToServer(EMAIL, DATA, { leaving: true })).toMatchObject({ ok: false, notSent: true });
    expect(none).not.toHaveBeenCalled();
    await sealAheadForServer(EMAIL, DATA);
    const spy = fetchAnswering(200, { syncedAt: "2026-12-23T10:00:00.000Z" });
    await pushToServer(EMAIL, DATA, { leaving: true, record: false });
    expect(isSealedCopy(sentData(spy))).toBe(true);
  });
});

// Owner, 25 Dec 2026: "Fix it now" (docs/plans/sealed-backup-keys.md).
describe("an upload and the recovery code the server has", () => {
  const TIME = { syncedAt: "2026-12-23T10:00:00.000Z" };
  const bodies = (spy: ReturnType<typeof vi.fn>) => spy.mock.calls.map((c) => JSON.parse(c[1].body));

  it("says it knows the wraps' rules, and sends this device's code with a sealed copy", async () => {
    await signedInWithKeys();
    vi.mocked(getRecoveryTokenForSync).mockResolvedValue("code-token");
    const spy = fetchAnswering(200, TIME);
    await pushToServer(EMAIL, DATA, { record: false });
    expect(bodies(spy)[0]).toMatchObject({ knowsWraps: true, recoveryToken: "code-token" });
  });

  it("doesn't send a code that no longer opens the copy", async () => {
    await signedInWithKeys();
    vi.mocked(getRecoveryTokenForSync).mockResolvedValue("old-code-token");
    const k = (await backupKeyForUpload("u1", DEK))!;
    const newer = { ...k.wraps, recovery: await wrapBackupKey(k.bk, await deriveWrapKey("recovery", "ZZZZ-YYYY-XXXX-WWWW", EMAIL)) };
    await adoptBackupKey("u1", DEK, k.bk, newer);
    const spy = fetchAnswering(200, TIME);
    await pushToServer(EMAIL, DATA, { record: false });
    expect(isSealedCopy(bodies(spy)[0].data)).toBe(true);
    expect(bodies(spy)[0]).not.toHaveProperty("recoveryToken");
  });

  it("told the code has changed, goes readable as before, now and next time", async () => {
    await signedInWithKeys();
    const spy = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ code: "recovery_code_changed", error: "server words" }) })
      .mockResolvedValue({ ok: true, status: 200, json: async () => TIME });
    vi.stubGlobal("fetch", spy);
    expect((await pushToServer(EMAIL, DATA, { record: false })).ok).toBe(true);
    await pushToServer(EMAIL, DATA, { record: false });
    expect(bodies(spy).map((b) => isSealedCopy(b.data))).toEqual([true, false, false]);
  });

  it("told so as the page goes away, leaves it to the ordinary upload", async () => {
    await signedInWithKeys();
    await sealAheadForServer(EMAIL, DATA);
    const spy = fetchAnswering(409, { code: "recovery_code_changed", error: "server words" });
    expect(await pushToServer(EMAIL, DATA, { leaving: true })).toMatchObject({ ok: false, notSent: true });
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("new credentials for an encrypted copy", () => {
  const T1 = "2026-12-23T10:00:00.000Z", T2 = "2026-12-23T10:00:05.000Z";
  const reply = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });
  async function copyAndWraps() {
    await signedInWithKeys();
    const k = (await backupKeyForUpload("u1", DEK))!;
    return { copy: await sealCopy(DATA, k.bk, k.wraps), keys: { bk: k.bk, wraps: k.wraps } };
  }

  it("a copy another device changed in between is wrapped again, and the wraps go with its own time", async () => {
    const { copy, keys } = await copyAndWraps();
    const spy = vi.fn()
      .mockResolvedValueOnce(reply(409, { code: "rewrap_needed", data: copy, syncedAt: T1 }))
      .mockResolvedValueOnce(reply(409, { code: "rewrap_needed", data: { ...copy, ct: "bmV3" }, syncedAt: T2 }))
      .mockResolvedValue(reply(200, { ok: true }));
    vi.stubGlobal("fetch", spy);
    const rewrap = vi.fn(async () => keys);
    expect(await relinkSync(EMAIL, "t", "new", "old", rewrap)).toEqual({ ok: true, rewrapped: keys });
    expect(spy.mock.calls.map((c) => JSON.parse(c[1].body).rewrap?.copySyncedAt)).toEqual([undefined, T1, T2]);
    expect(rewrap).toHaveBeenCalledTimes(2);
  });

  it("a copy nothing here opens: nothing more is sent", async () => {
    const { copy } = await copyAndWraps();
    const spy = fetchAnswering(409, { code: "rewrap_needed", data: copy, syncedAt: T1 });
    expect(await relinkSync(EMAIL, "t", "new", "old", async () => null)).toMatchObject({ ok: false, cannotOpen: true, error: CANNOT_OPEN_COPY });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("an answer lost once is asked for again; offline before anything was sent isn't uncertain", async () => {
    const { copy, keys } = await copyAndWraps();
    const spy = vi.fn()
      .mockResolvedValueOnce(reply(409, { code: "rewrap_needed", data: copy, syncedAt: T1 }))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(reply(409, { code: "rewrap_needed", data: copy, syncedAt: T1 }))
      .mockResolvedValue(reply(200, { ok: true }));
    vi.stubGlobal("fetch", spy);
    expect(await relinkSync(EMAIL, "t", "new", "old", async () => keys)).toMatchObject({ ok: true });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const r = await relinkSync(EMAIL, "t", "new", "old", async () => keys);
    expect(r).toMatchObject({ ok: false, unreachable: true });
    expect(r.uncertain).toBeUndefined();
  });
});

describe("a download", () => {
  async function sealedCopy() {
    const k = (await backupKeyForUpload("u1", DEK))!;
    return sealCopy(DATA, k.bk, k.wraps);
  }

  it("opens a sealed copy with the key kept here, so every caller gets the data as before", async () => {
    await signedInWithKeys();
    fetchAnswering(200, { data: await sealedCopy(), syncedAt: "2026-12-23T10:00:00.000Z", hasRecoveryCode: false });
    const r = await pullFromServer(EMAIL);
    expect(r.ok && r.data).toEqual(DATA);
  });

  it("reads a plain copy as before", async () => {
    await signedInWithKeys();
    fetchAnswering(200, { data: DATA, syncedAt: "2026-12-23T10:00:00.000Z", hasRecoveryCode: false });
    const r = await pullFromServer(EMAIL);
    expect(r.ok && r.data).toEqual(DATA);
  });

  it("with the password typed at sign-in, opens it on a new device and hands back the key", async () => {
    await signedInWithKeys();
    const copy = await sealedCopy();
    session = null;
    localStorage.clear();
    fetchAnswering(200, { data: copy, syncedAt: "2026-12-23T10:00:00.000Z", hasRecoveryCode: false });
    const r = await pullFromServer(EMAIL, { unlock: { password: PW } });
    expect(r.ok && r.data).toEqual(DATA);
    expect(r.ok && r.opened?.bk).toHaveLength(32);
  });

  it("a wrong secret at sign-in says the copy doesn't open, and stops nothing", async () => {
    await signedInWithKeys();
    const copy = await sealedCopy();
    session = null;
    localStorage.clear();
    fetchAnswering(200, { data: copy, syncedAt: "2026-12-23T10:00:00.000Z", hasRecoveryCode: false });
    expect(await pullFromServer(EMAIL, { unlock: { password: "not it" } })).toMatchObject({ ok: false, cannotOpen: true, error: CANNOT_OPEN_COPY });
    expect(isSyncRefused("u1")).toBe(false);
  });

  it("an automatic read this device can't open stops sync here until a sign-in", async () => {
    await signedInWithKeys();
    const copy = await sealedCopy();
    forgetBackupKeys("u1");
    fetchAnswering(200, { data: copy, syncedAt: "2026-12-23T10:00:00.000Z", hasRecoveryCode: false });
    expect(await pullFromServer(EMAIL)).toMatchObject({ ok: false, cannotOpen: true, credentialsRefused: true, error: SEALED_ELSEWHERE_MESSAGE });
    expect(isBackupSealedElsewhere("u1")).toBe(true);
  });
});
