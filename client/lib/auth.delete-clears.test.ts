// Delete account clears the key and sync token, and says whether this device ever synced
// (docs/plans/delete-clears-key.md). Live on 18 Dec 2026: after a delete, the data key and the sync token stayed in the
// tab, and so did essa_auto_pull_done_<id>.
//
// Perturbations (each turns a test here red): no clearEncryptionKey/clearSyncToken in deleteAccount; clearing them
// before the server call (it gets no token); reading the sync time after it was removed; leaving any of the three keys.
import { describe, it, expect, beforeEach, vi } from "vitest";
import { signUp, signIn, deleteAccount, listUsers } from "./auth";
import { deleteFromServer } from "./syncService";

vi.mock("./syncService", () => ({
  pullFromServer: vi.fn(async () => ({ ok: false, error: "No data on server yet. Push first." })),
  relinkSync: vi.fn(async () => ({ ok: false, error: "x" })),
  getRecoveryTokenForSync: vi.fn(),
  confirmOverwriteIfNeeded: vi.fn(async () => true),
  deleteFromServer: vi.fn(),
  recordSyncTime: vi.fn(),
  recordRestoreStored: vi.fn(() => true),
}));

const KEY_STORE = "essa_ek_v1";
const TOKEN_STORE = "essa_st_v1";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.mocked(deleteFromServer).mockReset();
});

/** The app's own flow: sign-up, then sign-in at once (app/sign-up/page.tsx), which makes the sync token. */
async function signedUp(): Promise<string> {
  const reg = await signUp("a@test.com", "Alice", "password12345");
  if (!reg.ok) throw new Error("setup failed");
  await signIn("a@test.com", "password12345");
  return listUsers()[0].id;
}

describe("the key and the sync token don't outlive the delete", () => {
  it("both are gone when the server delete succeeds, and the server call still got the token", async () => {
    const userId = await signedUp();
    expect(sessionStorage.getItem(KEY_STORE)).not.toBeNull(); // premise
    expect(sessionStorage.getItem(TOKEN_STORE)).not.toBeNull(); // premise
    vi.mocked(deleteFromServer).mockResolvedValue({ ok: true });
    await deleteAccount(userId);
    expect(deleteFromServer).toHaveBeenCalledWith("a@test.com", expect.any(String));
    expect(vi.mocked(deleteFromServer).mock.calls[0][1]).toBeTruthy();
    expect(sessionStorage.getItem(KEY_STORE)).toBeNull();
    expect(sessionStorage.getItem(TOKEN_STORE)).toBeNull();
  });

  it("both are gone when the server delete fails", async () => {
    const userId = await signedUp();
    vi.mocked(deleteFromServer).mockResolvedValue({ ok: false, error: "Could not reach server." });
    await deleteAccount(userId);
    expect(sessionStorage.getItem(KEY_STORE)).toBeNull();
    expect(sessionStorage.getItem(TOKEN_STORE)).toBeNull();
  });

  it("both are gone when the server delete throws", async () => {
    const userId = await signedUp();
    vi.mocked(deleteFromServer).mockRejectedValue(new Error("offline"));
    expect(await deleteAccount(userId)).toEqual({ serverCleanupOk: false, everSynced: false });
    expect(sessionStorage.getItem(KEY_STORE)).toBeNull();
    expect(sessionStorage.getItem(TOKEN_STORE)).toBeNull();
  });
});

describe("whether this device ever synced", () => {
  it("never synced: the server delete is still tried, and its failure says everSynced false", async () => {
    const userId = await signedUp();
    vi.mocked(deleteFromServer).mockResolvedValue({ ok: false, error: "Could not reach server." });
    expect(await deleteAccount(userId)).toEqual({ serverCleanupOk: false, everSynced: false });
    expect(deleteFromServer).toHaveBeenCalledTimes(1);
  });

  it("a recorded sync time says everSynced true, though the delete removes that time", async () => {
    const userId = await signedUp();
    localStorage.setItem(`essa_last_sync_${userId}`, "2026-12-01T09:00:00.000Z");
    vi.mocked(deleteFromServer).mockResolvedValue({ ok: false, error: "Could not reach server." });
    expect(await deleteAccount(userId)).toEqual({ serverCleanupOk: false, everSynced: true });
    expect(localStorage.getItem(`essa_last_sync_${userId}`)).toBeNull();
  });
});

describe("no per-account keys left behind", () => {
  it("auto-pull, refused-sync and declined-unlock marks go for this account, and stay for another", async () => {
    const userId = await signedUp();
    vi.mocked(deleteFromServer).mockResolvedValue({ ok: true });
    const keys = ["essa_auto_pull_done_", "essa_sync_refused_", "essa_password_changed_", "essa_device_unlock_declined_", "essa_email_ok_"];
    for (const k of keys) {
      localStorage.setItem(`${k}${userId}`, "1");
      localStorage.setItem(`${k}someone-else`, "1");
    }
    await deleteAccount(userId);
    for (const k of keys) {
      expect(localStorage.getItem(`${k}${userId}`), k).toBeNull();
      expect(localStorage.getItem(`${k}someone-else`), k).toBe("1");
    }
  });
});
