// A damaged backup isn't blamed on the password (docs/plans/damaged-backup-words.md). The real sign-in, reset and sync
// code; the server is a stand-in that keeps what it's sent, and the tests damage its copy.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { signUp, signIn, recoverAccount, regenerateRecoveryCode, restartDeviceFromServer } from "./auth";
import { fetchAndMerge, pullFromServer, pushToServer, CANNOT_OPEN_COPY, SEALED_ELSEWHERE_MESSAGE } from "./syncService";
import { forgetBackupKeys, isSealedCopy, type SealedCopy } from "./backupKey";
import { isBackupSealedElsewhere, isSyncRefused } from "./syncRefused";
import { DEFAULT_DATA, type LocalFinancials } from "./localData";

const EMAIL = "maya@example.test";
const PW = "correct horse battery";
const DAMAGED = "ESSA couldn't read your backup on the server. It's still there, unchanged.";
const DATA: LocalFinancials = { ...DEFAULT_DATA, userName: "Maya", income: 3456.78 };
const AT = "2026-12-26T08:00:00.000Z";

let stored: unknown;
let userId: string, code: string;
const answer = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });
const newDevice = () => { localStorage.clear(); sessionStorage.clear(); };

beforeEach(async () => {
  newDevice();
  stored = null;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (url.endsWith("/api/sync/push")) { stored = body.data; return answer(200, { syncedAt: AT }); }
    if (url.endsWith("/api/sync/pull")) return stored ? answer(200, { ok: true, data: stored, syncedAt: AT, hasRecoveryCode: true }) : answer(200, { ok: false, notFound: true });
    if (url.endsWith("/api/sync/relink")) {
      if (!body.rewrap) return answer(409, { code: "rewrap_needed", data: stored, syncedAt: AT, error: "server words" });
      stored = { ...(stored as SealedCopy), wraps: body.rewrap.wraps };
      return answer(200, { ok: true });
    }
    return answer(404, { error: "not here" });
  }));
  const made = await signUp(EMAIL, "Maya", PW);
  if (!made.ok) throw new Error(made.error);
  code = made.recoveryCode;
  const s = await signIn(EMAIL, PW);
  if (!s.ok) throw new Error(s.error);
  userId = s.session.userId;
  if (!(await pushToServer(EMAIL, DATA)).ok) throw new Error("setup failed");
  expect(isSealedCopy(stored)).toBe(true); // premise
});
afterEach(() => { vi.unstubAllGlobals(); });

/** The data no longer opens; both locks still do. */
function damageData() {
  const s = stored as SealedCopy;
  const at = Math.floor(s.ct.length / 2);
  stored = { ...s, ct: s.ct.slice(0, at) + (s.ct[at] === "A" ? "B" : "A") + s.ct.slice(at + 1) };
  return JSON.stringify(stored);
}

describe("the data is damaged", () => {
  it("a device already signed in says the copy can't be read, and doesn't ask for a sign-in", async () => {
    damageData();
    expect(await pullFromServer(EMAIL)).toMatchObject({ ok: false, unreadable: true, error: DAMAGED });
    expect(await fetchAndMerge(EMAIL, () => DATA)).toMatchObject({ ok: false, unreadable: true });
    expect(isSyncRefused(userId)).toBe(false);
    expect(isBackupSealedElsewhere(userId)).toBe(false);
  });

  it("signing out and in again, as ESSA used to ask, still says it, and uploads nothing over it", async () => {
    const before = damageData();
    await pullFromServer(EMAIL);
    sessionStorage.clear();
    expect((await signIn(EMAIL, PW)).ok).toBe(true);
    expect(await pullFromServer(EMAIL)).toMatchObject({ ok: false, unreadable: true });
    expect(await pushToServer(EMAIL, { ...DATA, income: 4000 })).toMatchObject({ ok: false, unreadable: true });
    expect(JSON.stringify(stored)).toBe(before);
  });

  it("a new device with the right password says the password is right and the copy can't be read", async () => {
    damageData();
    newDevice();
    expect(await signIn(EMAIL, PW)).toEqual({ ok: false, error: "Your password is right, but " + DAMAGED });
  });

  it("starting this device over from the server says the same", async () => {
    damageData();
    expect(await restartDeviceFromServer(EMAIL, PW)).toEqual({ ok: false, error: "Your password is right, but " + DAMAGED });
  });

  it("a password reset on a new device doesn't blame the recovery code, and changes nothing", async () => {
    const before = damageData();
    newDevice();
    expect(await recoverAccount(EMAIL, code, "a brand new password")).toEqual({ ok: false, error: "Your password wasn't reset. " + DAMAGED });
    expect(JSON.stringify(stored)).toBe(before);
  });

  it("a new recovery code isn't given, and the reason is the copy", async () => {
    const before = damageData();
    const r = await regenerateRecoveryCode(userId);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toMatch(/^Your recovery code wasn't changed\. ESSA couldn't read your backup on the server/);
      expect(r.error).not.toMatch(/needs your password/);
    }
    expect(JSON.stringify(stored)).toBe(before);
  });
});

it("a copy marked encrypted with a part missing is damaged, not from a newer ESSA", async () => {
  const { wraps: _wraps, ...rest } = stored as SealedCopy;
  stored = rest;
  expect(await pullFromServer(EMAIL)).toMatchObject({ ok: false, unreadable: true, error: DAMAGED });
});

describe("the copy is whole", () => {
  it("a password that doesn't open it is still told so", async () => {
    newDevice();
    expect(await signIn(EMAIL, "not the password at all")).toEqual({ ok: false, error: CANNOT_OPEN_COPY });
  });

  it("a device that keeps no key for it still asks for a sign-in", async () => {
    forgetBackupKeys(userId);
    expect(await pullFromServer(EMAIL)).toMatchObject({ ok: false, credentialsRefused: true, error: SEALED_ELSEWHERE_MESSAGE });
  });
});
