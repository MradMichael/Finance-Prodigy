// App plan item 3: what switches device unlock off. The saved backup token comes from the password, so every path
// that changes this device's password switches it off, as do Delete account and the explicit Sign out. The forced
// sign-out of a session without its key (every cold start) must not: that's the moment it exists for.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { signOut, deleteAccount, updateDevicePassword, restartDeviceFromServer, recoverAccount } from "./auth";
import { deviceUnlockAccount, setDeviceUnlockPluginForTests } from "./deviceUnlock";

const saved = process.env.NEXT_PUBLIC_ESSA_TARGET;
const MARK = "essa_device_unlock_v1";
const USER = { id: "u1", email: "maya@example.test", name: "Maya", pwHash: "pbkdf2:x", createdAt: "2026-01-01" };

describe("what switches device unlock off", () => {
  beforeEach(() => {
    localStorage.clear(); sessionStorage.clear();
    process.env.NEXT_PUBLIC_ESSA_TARGET = "app";
    setDeviceUnlockPluginForTests({ isAvailable: vi.fn(), setData: vi.fn(), getSecureData: vi.fn(), deleteData: vi.fn(async () => {}) });
    localStorage.setItem("essa_users_v1", JSON.stringify([USER]));
    localStorage.setItem(MARK, JSON.stringify({ userId: USER.id, email: USER.email }));
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 401 }));
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.NEXT_PUBLIC_ESSA_TARGET; else process.env.NEXT_PUBLIC_ESSA_TARGET = saved;
    setDeviceUnlockPluginForTests(null);
    vi.restoreAllMocks();
  });

  it("not the forced sign-out of a session without its key", () => {
    signOut();
    expect(deviceUnlockAccount()).not.toBeNull();
  });

  it("Delete account", async () => {
    await deleteAccount(USER.id);
    expect(deviceUnlockAccount()).toBeNull();
  });

  it.each([
    ["bringing the device up to date with the previous password", () => updateDevicePassword(USER.email, "new-password-1", "old")],
    ["starting again from the backup", () => restartDeviceFromServer(USER.email, "new-password-1")],
    ["account recovery", () => recoverAccount(USER.email, "AAAA-BBBB", "new-password-1")],
  ])("%s", async (_name, run) => {
    await run().catch(() => {});
    expect(deviceUnlockAccount()).toBeNull();
  });

  it("leaves another account's device unlock alone", async () => {
    localStorage.setItem(MARK, JSON.stringify({ userId: "u2", email: "sam@example.test" }));
    await recoverAccount(USER.email, "AAAA-BBBB", "new-password-1").catch(() => {});
    expect(deviceUnlockAccount()).not.toBeNull();
  });
});
