// docs/plans/change-password.md: what changing the password does on this device, with the server's answers made up. The
// change against the real server is in server/test/change-password-devices.test.ts.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { signUp, signIn, signOut, changePassword, getSession } from "./auth";
import { getSyncToken, restoreSyncToken } from "./crypto";
import { pushToServer, pullFromServer } from "./syncService";
import { setDeviceUnlockPluginForTests, deviceUnlockAccount, turnOnDeviceUnlock, type UnlockPlugin } from "./deviceUnlock";
import { CHANGE_PASSWORD } from "./passwordMessages";
import { DEFAULT_DATA } from "./localData";

const EMAIL = "maya@example.test";
const OLD = "correct horse battery";
const NEW = "a much newer password";
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const REFUSED = () => answer(401, { code: "credentials_refused", error: "Invalid sync credentials for this account." });
const sent: string[] = [];
let reply: (path: string) => Promise<Response>;

let id = "";
beforeEach(async () => {
  localStorage.clear(); sessionStorage.clear(); sent.length = 0;
  reply = async (path) => (path.endsWith("/change-password") ? answer(200, { ok: true }) : answer(200, { ok: false, notFound: true }));
  vi.stubGlobal("fetch", async (url: string) => { sent.push(String(url)); return reply(String(url)); });
  await signUp(EMAIL, "Maya", OLD);
  const r = await signIn(EMAIL, OLD);
  if (!r.ok) throw new Error(r.error);
  id = r.session.userId;
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); setDeviceUnlockPluginForTests(null); });
const row = () => JSON.parse(localStorage.getItem("essa_users_v1")!)[0];

it("only the password's hash and its lock change here", async () => {
  const before = row();
  expect(await changePassword(id, OLD, NEW)).toEqual({ ok: true, fingerprintOff: false });
  const { pwHash, wrappedDekPassword, ...rest } = row();
  const { pwHash: h, wrappedDekPassword: w, ...same } = before;
  expect(rest).toEqual(same);
  expect(pwHash).not.toBe(h);
  expect(wrappedDekPassword).not.toEqual(w);
});

describe("fingerprint unlock, in the phone app", () => {
  const removed = vi.fn(async () => {});
  beforeEach(async () => {
    vi.stubEnv("NEXT_PUBLIC_ESSA_TARGET", "app");
    vi.stubEnv("NEXT_PUBLIC_ESSA_API_BASE", "https://api.example.test");
    removed.mockClear();
    setDeviceUnlockPluginForTests({ isAvailable: async () => ({ isAvailable: true }), setData: async () => {}, getSecureData: async () => ({ value: "" }), deleteData: removed } as unknown as UnlockPlugin);
    expect((await turnOnDeviceUnlock()).ok).toBe(true);
  });
  afterEach(() => { vi.unstubAllEnvs(); });

  it("goes off with the old password, and it says so", async () => {
    expect(await changePassword(id, OLD, NEW)).toEqual({ ok: true, fingerprintOff: true });
    expect(deviceUnlockAccount()).toBeNull();
    await new Promise((r) => setTimeout(r, 0));
    expect(removed).toHaveBeenCalled();
  });

  it("stays on when the change is refused, with everything on this device as it was", async () => {
    const before = localStorage.getItem("essa_users_v1");
    reply = async () => REFUSED();
    expect(await changePassword(id, OLD, NEW)).toEqual({ ok: false, error: CHANGE_PASSWORD.newerPassword });
    reply = async () => answer(429, { accountLocked: true, error: "Too many attempts." });
    expect(await changePassword(id, OLD, NEW)).toEqual({ ok: false, error: CHANGE_PASSWORD.refused("Too many attempts.") });
    reply = async () => new Response("<html>Gateway Timeout</html>", { status: 504 });
    expect(await changePassword(id, OLD, NEW)).toEqual({ ok: false, error: CHANGE_PASSWORD.noAnswer });
    expect(localStorage.getItem("essa_users_v1")).toBe(before);
    expect(deviceUnlockAccount()).not.toBeNull();
  });
});

it("the server took it and this device can't store it: it says which password works where", async () => {
  const set = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
    if (k === "essa_users_v1") throw new DOMException("full", "QuotaExceededError");
    set.call(this, k, v);
  });
  const r = await changePassword(id, OLD, NEW);
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toMatch(/^Your backup has the new password, but this device couldn't store it\./);
  vi.restoreAllMocks();
  signOut();
  expect((await signIn(EMAIL, OLD)).ok).toBe(true);
});

it("needs the account that's signed in and unlocked", async () => {
  signOut();
  expect(await changePassword(id, OLD, NEW)).toEqual({ ok: false, error: CHANGE_PASSWORD.locked });
  expect(sent.some((p) => p.endsWith("/change-password"))).toBe(false);
});

describe("a request already on its way when the password changes", () => {
  it("is a failure to try again, not a stopped device", async () => {
    expect(getSession()?.userId).toBe(id);
    for (const send of [() => pullFromServer(EMAIL), () => pushToServer(EMAIL, { ...DEFAULT_DATA, income: 5 })]) {
      const mine = getSyncToken()!;
      reply = async () => { restoreSyncToken("the new password's"); return REFUSED(); };
      const r = await send();
      expect(r).toMatchObject({ ok: false, unreachable: true });
      expect((r as { credentialsRefused?: boolean }).credentialsRefused).toBeUndefined();
      restoreSyncToken(mine);
    }
  });

  it("one refused for this device's own password still stops it", async () => {
    reply = async () => REFUSED();
    expect(await pullFromServer(EMAIL)).toMatchObject({ ok: false, credentialsRefused: true });
  });
});
