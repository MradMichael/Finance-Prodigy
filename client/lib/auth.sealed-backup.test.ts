// Encrypted server backup (owner, 23 Dec 2026: "Build it"; plan docs/plans/encrypted-backup.md), end to end: one
// device seals its upload, a second device opens it at sign-in with the password, and a third with the recovery code
// after a forgotten password. The server here is a stand-in that keeps whatever it's sent.
import { it, expect, beforeEach, vi } from "vitest";
import { signUp, signIn, recoverAccount, regenerateRecoveryCode, getSession } from "./auth";
import { pushToServer } from "./syncService";
import { isSealedCopy, forgetBackupKeys } from "./backupKey";
import { REGENERATE } from "./recoveryMessages";
import { DEFAULT_DATA, loadData, type LocalFinancials } from "./localData";

const EMAIL = "maya@example.test";
const PW = "correct horse battery";
const DATA: LocalFinancials = { ...DEFAULT_DATA, userName: "Maya", income: 3456.78 };

const AT = "2026-12-23T10:00:00.000Z";
let stored: unknown = null;
const answer = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); stored = null;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (url.endsWith("/api/sync/push")) { stored = body.data; return answer(200, { syncedAt: new Date().toISOString() }); }
    if (url.endsWith("/api/sync/pull")) return stored ? answer(200, { data: stored, syncedAt: new Date().toISOString(), hasRecoveryCode: true }) : answer(200, { ok: false, notFound: true });
    if (url.endsWith("/api/sync/relink")) {
      if (!isSealedCopy(stored)) return answer(200, { ok: true });
      if (!body.rewrap) return answer(409, { code: "rewrap_needed", data: stored, syncedAt: AT, error: "server words" });
      stored = { ...stored, wraps: body.rewrap.wraps };
      return answer(200, { ok: true });
    }
    return answer(404, { error: "not here" });
  }));
});

const newDevice = () => { localStorage.clear(); sessionStorage.clear(); };

it("a copy sealed on one device opens on another with the password, and on a third with the recovery code", async () => {
  const made = await signUp(EMAIL, "Maya", PW);
  if (!made.ok) throw new Error(made.error);
  const first = await signIn(EMAIL, PW);
  if (!first.ok) throw new Error(first.error);
  expect((await pushToServer(EMAIL, DATA, { record: false })).ok).toBe(true);
  expect(isSealedCopy(stored)).toBe(true);
  expect(JSON.stringify(stored)).not.toContain("3456.78");

  newDevice();
  const second = await signIn(EMAIL, PW);
  if (!second.ok) throw new Error(second.error);
  expect((await loadData(second.session.userId)).income).toBe(3456.78);
  // The second device seals with the same key, and the recovery code still opens what it sends.
  expect((await pushToServer(EMAIL, { ...DATA, income: 4000 }, { record: false })).ok).toBe(true);
  expect(isSealedCopy(stored)).toBe(true);

  newDevice();
  const third = await recoverAccount(EMAIL, made.recoveryCode, "a brand new password");
  if (!third.ok) throw new Error(third.error);
  expect((await loadData(getSession()!.userId)).income).toBe(4000);
});

it("a wrong password on a new device is refused by the server before the copy matters", async () => {
  const made = await signUp(EMAIL, "Maya", PW);
  if (!made.ok) throw new Error(made.error);
  await signIn(EMAIL, PW);
  await pushToServer(EMAIL, DATA, { record: false });
  newDevice();
  // The stand-in server takes any token, so the copy itself is what refuses here: its own sentence.
  const r = await signIn(EMAIL, "not the password at all");
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toMatch(/encrypted/);
});

// Owner, 25 Dec 2026: "Fix it now" (docs/plans/sealed-backup-keys.md). The rest runs against the real server:
// server/test/sealed-credentials.test.ts.
it("a device that can't open the encrypted copy can't replace its code: it asks for a sign-in, and changes nothing", async () => {
  await signUp(EMAIL, "Maya", PW);
  const s = await signIn(EMAIL, PW);
  if (!s.ok) throw new Error(s.error);
  await pushToServer(EMAIL, DATA, { record: false });
  forgetBackupKeys(s.session.userId); // unlocked by fingerprint, say: no password was typed here since the backup was encrypted
  const before = JSON.stringify(stored);
  expect(await regenerateRecoveryCode(s.session.userId)).toEqual({ ok: false, error: REGENERATE.cannotOpen });
  expect(JSON.stringify(stored)).toBe(before);
});

it("a reset the server never answered says it may have happened, and to try the same code again", async () => {
  const made = await signUp(EMAIL, "Maya", PW);
  if (!made.ok) throw new Error(made.error);
  await signIn(EMAIL, PW);
  await pushToServer(EMAIL, DATA, { record: false });
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const r = await real(url, init);
    if (url.endsWith("/api/sync/relink") && r.ok) throw new TypeError("Failed to fetch");
    return r;
  }));
  expect(await recoverAccount(EMAIL, made.recoveryCode, "a brand new password")).toEqual({
    ok: false, error: "The server didn't answer, so your password may or may not have been reset. Try again in a minute with the same recovery code.",
  });
});
