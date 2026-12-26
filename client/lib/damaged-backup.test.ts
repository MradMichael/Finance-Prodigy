// A backup ESSA can't read is never replaced without a choice (docs/plans/damaged-backup-kept.md). The server here keeps
// one copy and answers as the real one does; what it's sent is what the tests look at.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
vi.mock("./auth", () => ({ getRecoveryTokenForSync: vi.fn(async () => undefined), getSession: () => ({ userId: "u1", email: "u1@example.com", name: "U One" }) }));
import { applyBackupChoice, fetchAndMerge, mergeAndPush, pullFromServer, pushToServer, recordSyncTime } from "./syncService";
import { activateSessionKey } from "./crypto";
import { backupKeyForUpload, sealCopy, storeBackupSecrets } from "./backupKey";
import { DEFAULT_DATA, syncAllowed, type LocalFinancials } from "./localData";

const EMAIL = "u1@example.com";
const TEXT = "ESSA couldn't read your backup on the server. It's still there, unchanged.";
const T1 = "2026-12-26T08:00:00.000Z";
const LOCAL = { ...DEFAULT_DATA, income: 3000, syncChoice: { enabled: true, decidedAt: "2026-12-01T12:00:00.000Z" } } as LocalFinancials;
const DAMAGED = { foo: 1 };

let copy: unknown;
let calls: string[];
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  sessionStorage.setItem("essa_st_v1", "tok");
  recordSyncTime("u1", T1); // this device's last sync matches the server's copy, so the server would take its upload
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    calls.push(url.replace("/api/sync", "") || "/delete");
    const answer = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (url === "/api/sync/pull") return copy === undefined ? answer({ ok: false, notFound: true }) : answer({ ok: true, data: copy, syncedAt: T1, hasRecoveryCode: true });
    if (url === "/api/sync/push") { copy = JSON.parse(String(init.body)).data; return answer({ ok: true, syncedAt: "2026-12-26T09:00:00.000Z" }); }
    if (url === "/api/sync") { copy = undefined; return answer({ ok: true }); }
    throw new Error("unexpected " + url);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("turning backup on", () => {
  it("over a damaged copy uploads nothing, says why, and keeps the choice", async () => {
    copy = DAMAGED;
    const { data, result } = await applyBackupChoice(EMAIL, LOCAL, "on");
    expect(calls).toEqual(["/pull"]);
    expect(copy).toBe(DAMAGED);
    expect(result).toMatchObject({ ok: false, unreadable: true, error: TEXT });
    expect(syncAllowed(data)).toBe(true);
  });

  it("over an encrypted copy that no longer opens uploads nothing", async () => {
    const dek = new Uint8Array(32).fill(9);
    activateSessionKey(dek);
    await storeBackupSecrets("u1", dek, EMAIL, { password: "correct horse battery", recoveryCode: "K7QM-4XPZ-9RTL-2WJC" });
    const k = (await backupKeyForUpload("u1", dek))!;
    const sealed = await sealCopy(LOCAL, k.bk, k.wraps);
    const broken = { ...sealed, ct: sealed.ct.slice(0, -8) + "AAAAAAA=" };
    copy = broken;
    const { result } = await applyBackupChoice(EMAIL, LOCAL, "on");
    expect(result?.ok).toBe(false);
    expect(calls).toEqual(["/pull"]);
    expect(copy).toBe(broken);
  });

  it("when the copy can't be reached to look at it, uploads nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => { calls.push(url); throw new TypeError("Failed to fetch"); }));
    const { result } = await applyBackupChoice(EMAIL, LOCAL, "on");
    expect(calls).toEqual(["/api/sync/pull"]);
    expect(result).toMatchObject({ ok: false, unreachable: true });
  });

  it("over a copy that opens, or with none there, uploads as before", async () => {
    copy = { ...DEFAULT_DATA, income: 2000 };
    expect((await applyBackupChoice(EMAIL, LOCAL, "on")).result?.ok).toBe(true);
    copy = undefined;
    expect((await applyBackupChoice(EMAIL, LOCAL, "on")).result?.ok).toBe(true);
    expect(calls).toEqual(["/pull", "/push", "/pull", "/push"]);
  });
});

it("an empty account's upload reads the copy first, finds it damaged, and doesn't replace it", async () => {
  copy = DAMAGED;
  expect(await pushToServer(EMAIL, DEFAULT_DATA)).toMatchObject({ ok: false, unreadable: true });
  expect(calls).toEqual(["/pull"]);
  expect(copy).toBe(DAMAGED);
});

describe("once a read has found the copy damaged", () => {
  beforeEach(async () => { copy = DAMAGED; await fetchAndMerge(EMAIL, () => LOCAL); calls = []; });

  it("the fetch and the merge say it's the copy, not the connection", async () => {
    expect(await fetchAndMerge(EMAIL, () => LOCAL)).toMatchObject({ ok: false, unreadable: true });
    expect(await mergeAndPush(EMAIL, LOCAL)).toMatchObject({ ok: false, unreadable: true });
  });

  it("no later upload leaves this device, the one sent as the page closes included", async () => {
    expect(await pushToServer(EMAIL, { ...LOCAL, income: 3100 })).toMatchObject({ ok: false, unreadable: true, error: TEXT });
    expect(await pushToServer(EMAIL, { ...LOCAL, income: 3100 }, { leaving: true })).toMatchObject({ ok: false, unreadable: true });
    expect(calls).toEqual([]);
    expect(copy).toBe(DAMAGED);
  });

  it("a copy that opens again, sent by another device, lets uploads go", async () => {
    copy = { ...DEFAULT_DATA, income: 2000 };
    expect((await pullFromServer(EMAIL)).ok).toBe(true);
    expect((await pushToServer(EMAIL, LOCAL)).ok).toBe(true);
  });

  it("deleting the server copy and turning backup on again starts a new one", async () => {
    await applyBackupChoice(EMAIL, LOCAL, "off-delete");
    expect(copy).toBeUndefined();
    expect((await applyBackupChoice(EMAIL, LOCAL, "on")).result?.ok).toBe(true);
    expect((copy as LocalFinancials).income).toBe(3000);
  });

  it("Reset all data still replaces it: its own confirm said so", async () => {
    expect((await pushToServer(EMAIL, DEFAULT_DATA, { allowEmptyOverwrite: true })).ok).toBe(true);
    expect((await pushToServer(EMAIL, LOCAL)).ok).toBe(true);
  });
});
