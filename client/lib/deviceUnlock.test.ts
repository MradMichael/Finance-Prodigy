// App plan item 3 (owner, 2026-12-12, "Start building"): in the phone app, a fingerprint or face can open ESSA in
// place of the password after a restart. The password-every-cold-start rule (D1) stays on the website.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  setDeviceUnlockPluginForTests, canOfferDeviceUnlock, deviceUnlockAccount, turnOnDeviceUnlock,
  unlockWithDevice, forgetDeviceUnlock, declineDeviceUnlock, wasDeviceUnlockDeclined, type UnlockPlugin,
} from "./deviceUnlock";
import { activateSessionKey, toB64, getActiveDek, getSyncToken, hasActiveKey } from "./crypto";
import { getSession, hasValidSession } from "./auth";

const saved = process.env.NEXT_PUBLIC_ESSA_TARGET;
const USER = { id: "u1", email: "maya@example.test", name: "Maya" };
const DEK = new Uint8Array(32).map((_, i) => i + 1);

function fakePlugin(over: Partial<UnlockPlugin> = {}) {
  const store = new Map<string, string>();
  const plugin: UnlockPlugin & { store: Map<string, string> } = {
    store,
    isAvailable: vi.fn(async () => ({ isAvailable: true })),
    setData: vi.fn(async (o) => { store.set(o.key, o.value); }),
    getSecureData: vi.fn(async (o) => {
      const v = store.get(o.key);
      if (v === undefined) throw Object.assign(new Error("No protected data found"), { code: "21" });
      return { value: v };
    }),
    deleteData: vi.fn(async (o) => { store.delete(o.key); }),
    ...over,
  };
  return plugin;
}

function signedIn() {
  localStorage.setItem("essa_users_v1", JSON.stringify([{ ...USER, pwHash: "x", createdAt: "2026-01-01" }]));
  localStorage.setItem("essa_session_v1", JSON.stringify({ userId: USER.id, email: USER.email, name: USER.name }));
  activateSessionKey(DEK);
  sessionStorage.setItem("essa_st_v1", "token-from-password");
}

function coldStart() {
  // What a restart of the app leaves: the per-session key and token are gone; the stale session is cleared by Home.
  sessionStorage.clear();
  localStorage.removeItem("essa_session_v1");
}

describe("device unlock", () => {
  beforeEach(() => {
    localStorage.clear(); sessionStorage.clear();
    process.env.NEXT_PUBLIC_ESSA_TARGET = "app";
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.NEXT_PUBLIC_ESSA_TARGET; else process.env.NEXT_PUBLIC_ESSA_TARGET = saved;
    setDeviceUnlockPluginForTests(null);
  });

  it("is never offered on the website, whatever the browser can do", async () => {
    delete process.env.NEXT_PUBLIC_ESSA_TARGET;
    const plugin = fakePlugin();
    setDeviceUnlockPluginForTests(plugin);
    expect(await canOfferDeviceUnlock()).toBe(false);
    expect(plugin.isAvailable).not.toHaveBeenCalled();
    signedIn();
    expect((await turnOnDeviceUnlock()).ok).toBe(false);
    expect(plugin.setData).not.toHaveBeenCalled();
  });

  it("is offered in the app only when the phone has a fingerprint or face set up", async () => {
    setDeviceUnlockPluginForTests(fakePlugin());
    expect(await canOfferDeviceUnlock()).toBe(true);
    setDeviceUnlockPluginForTests(fakePlugin({ isAvailable: vi.fn(async () => ({ isAvailable: false })) }));
    expect(await canOfferDeviceUnlock()).toBe(false);
    setDeviceUnlockPluginForTests(fakePlugin({ isAvailable: vi.fn(async () => { throw new Error("no plugin"); }) }));
    expect(await canOfferDeviceUnlock()).toBe(false);
  });

  it("keeps the data key only behind the phone's biometric lock, asked fresh for every read", async () => {
    const plugin = fakePlugin();
    setDeviceUnlockPluginForTests(plugin);
    signedIn();
    expect((await turnOnDeviceUnlock()).ok).toBe(true);
    const opts = (plugin.setData as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(opts.accessControl).toBe(1); // BIOMETRY_CURRENT_SET: a fingerprint added later can't open it
    expect(opts.authValidityDuration ?? 0).toBe(0);
    // Nothing secret is left where any page script can read it.
    coldStart();
    expect(JSON.stringify({ ...localStorage })).not.toContain(toB64(DEK));
    expect(JSON.stringify({ ...localStorage })).not.toContain("token-from-password");
    expect(deviceUnlockAccount()).toEqual({ userId: USER.id, email: USER.email });
  });

  it("after a restart, a fingerprint brings back the session, its data key and its backup token", async () => {
    setDeviceUnlockPluginForTests(fakePlugin());
    signedIn();
    await turnOnDeviceUnlock();
    coldStart();
    expect(hasValidSession()).toBe(false);
    const r = await unlockWithDevice();
    expect(r.ok).toBe(true);
    expect(hasValidSession()).toBe(true);
    expect(getSession()).toEqual({ userId: USER.id, email: USER.email, name: USER.name });
    expect(getActiveDek()).toEqual(DEK);
    expect(getSyncToken()).toBe("token-from-password");
  });

  it("a cancelled prompt opens nothing and says nothing; the password still works", async () => {
    const plugin = fakePlugin();
    setDeviceUnlockPluginForTests(plugin);
    signedIn();
    await turnOnDeviceUnlock();
    coldStart();
    plugin.getSecureData = vi.fn(async () => { throw Object.assign(new Error("User cancelled"), { code: "16" }); });
    const r = await unlockWithDevice();
    expect(r).toEqual({ ok: false, error: "" });
    expect(hasActiveKey()).toBe(false);
    expect(deviceUnlockAccount()).not.toBeNull(); // still on for next time
  });

  it("when the phone's fingerprints changed, it switches itself off and says so", async () => {
    const plugin = fakePlugin();
    setDeviceUnlockPluginForTests(plugin);
    signedIn();
    await turnOnDeviceUnlock();
    coldStart();
    plugin.store.clear(); // Android drops the key when a fingerprint is added
    const r = await unlockWithDevice();
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/password/i);
    expect(deviceUnlockAccount()).toBeNull();
  });

  it("refuses a saved key for an account no longer on this phone", async () => {
    setDeviceUnlockPluginForTests(fakePlugin());
    signedIn();
    await turnOnDeviceUnlock();
    coldStart();
    localStorage.setItem("essa_users_v1", "[]");
    const r = await unlockWithDevice();
    expect(r.ok).toBe(false);
    expect(hasActiveKey()).toBe(false);
    expect(getSession()).toBeNull();
    expect(deviceUnlockAccount()).toBeNull();
  });

  it("forgetting removes the saved key from the phone too", async () => {
    const plugin = fakePlugin();
    setDeviceUnlockPluginForTests(plugin);
    signedIn();
    await turnOnDeviceUnlock();
    forgetDeviceUnlock();
    expect(deviceUnlockAccount()).toBeNull();
    await vi.waitFor(() => expect(plugin.store.size).toBe(0));
  });

  it("remembers 'Not now' per account, so the offer isn't made at every sign-in", () => {
    expect(wasDeviceUnlockDeclined(USER.id)).toBe(false);
    declineDeviceUnlock(USER.id);
    expect(wasDeviceUnlockDeclined(USER.id)).toBe(true);
    expect(wasDeviceUnlockDeclined("someone-else")).toBe(false);
  });
});
