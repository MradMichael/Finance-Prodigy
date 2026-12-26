// The device's list of accounts holds the keys that open each account's data. One that can't be read is never taken for
// an empty list and written over (docs/plans/four-from-the-list.md, 1).
//
// Perturbations (each turns a test here red): writing a new list without keeping the old one; dropping the broken rows;
// writing an empty list over one that can't be read; a sign-up that doesn't ask; removing the kept list while another
// account's data is still here.
import { it, expect, beforeEach, afterEach, vi } from "vitest";
import { signUp, signIn, recoverAccount, updateProfile, deleteAccount, listUsers } from "./auth";
import { pullFromServer, relinkSync, confirmOverwriteIfNeeded, deleteFromServer } from "./syncService";
import { DEFAULT_DATA } from "./localData";

vi.mock("./syncService", () => ({
  pullFromServer: vi.fn(), relinkSync: vi.fn(), confirmOverwriteIfNeeded: vi.fn(), deleteFromServer: vi.fn(),
  getRecoveryTokenForSync: vi.fn(), recordSyncTime: vi.fn(), recordRestoreStored: vi.fn(() => true),
}));

const USERS = "essa_users_v1";
const PASSWORD = "password12345";
const NOT_READ = /couldn't read the list of accounts on this device/;
const kept = () => Object.keys(localStorage).filter((k) => k.startsWith("essa_unreadable_users_")).map((k) => localStorage.getItem(k));
const ask = vi.fn();

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  ask.mockReset().mockReturnValue(true);
  vi.stubGlobal("confirm", ask);
  vi.mocked(pullFromServer).mockReset().mockResolvedValue({ ok: false, error: "No data on server yet. Push first." });
  vi.mocked(relinkSync).mockReset().mockResolvedValue({ ok: false, error: "Could not verify ownership of this account's sync data." });
  vi.mocked(confirmOverwriteIfNeeded).mockReset().mockResolvedValue(true);
  vi.mocked(deleteFromServer).mockReset().mockResolvedValue({ ok: true });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** Maya's account and data on this device, then her list cut short, as a write that stopped halfway leaves it. */
async function brokenList(): Promise<{ id: string; text: string }> {
  const reg = await signUp("maya@example.test", "Maya", PASSWORD);
  if (!reg.ok) throw new Error("setup: " + reg.error);
  const { id } = listUsers()[0];
  localStorage.setItem(`essa_data_${id}`, "maya's encrypted record");
  const text = localStorage.getItem(USERS)!.slice(0, -20);
  localStorage.setItem(USERS, text);
  return { id, text };
}

it("a sign-up asks first, and Cancel changes nothing", async () => {
  const { text } = await brokenList();
  ask.mockReturnValue(false);
  const r = await signUp("new@example.test", "New", PASSWORD);
  expect(r).toEqual({ ok: false, error: "Cancelled — nothing on this device was changed." });
  expect(ask).toHaveBeenCalledTimes(1);
  expect(ask.mock.calls[0][0]).toMatch(NOT_READ);
  expect(localStorage.getItem(USERS)).toBe(text);
  expect(kept()).toEqual([]);
});

it("a sign-up that goes ahead keeps the old list, exactly as it was, and the new account works", async () => {
  const { id, text } = await brokenList();
  expect((await signUp("new@example.test", "New", PASSWORD)).ok).toBe(true);
  expect(kept()).toEqual([text]);
  expect(listUsers().map((u) => u.email)).toEqual(["new@example.test"]);
  expect(localStorage.getItem(`essa_data_${id}`)).toBe("maya's encrypted record");
  expect((await signIn("new@example.test", PASSWORD)).ok).toBe(true);
});

it("when the old list can't be kept, it isn't replaced", async () => {
  const { text } = await brokenList();
  const { setItem } = Storage.prototype;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
    if (k.startsWith("essa_unreadable_users_")) throw new DOMException("full", "QuotaExceededError");
    setItem.call(this, k, v);
  });
  await expect(signUp("new@example.test", "New", PASSWORD)).rejects.toThrow();
  expect(localStorage.getItem(USERS)).toBe(text);
});

it("sign-in and recovery say the list couldn't be read, not that there's no account", async () => {
  const { text } = await brokenList();
  const r = await signIn("maya@example.test", PASSWORD);
  expect(r).toEqual({ ok: false, error: expect.stringMatching(NOT_READ) });
  const rec = await recoverAccount("maya@example.test", "ABCD-EFGH-JKLM-NPQR", "another-password");
  expect(rec).toEqual({ ok: false, error: expect.stringMatching(NOT_READ) });
  expect(localStorage.getItem(USERS)).toBe(text);
});

it("signing in with a backup brings the account back and keeps the old list", async () => {
  const { text } = await brokenList();
  vi.mocked(pullFromServer).mockResolvedValue({ ok: true, data: { ...DEFAULT_DATA, userName: "Maya" }, syncedAt: "2026-12-26T10:00:00.000Z", hasRecoveryCode: true } as never);
  expect((await signIn("maya@example.test", PASSWORD)).ok).toBe(true);
  expect(kept()).toEqual([text]);
  expect(listUsers().map((u) => u.email)).toEqual(["maya@example.test"]);
});

it("a name change never writes an empty list over one that can't be read", async () => {
  const { id, text } = await brokenList();
  updateProfile(id, "Maya N");
  expect(localStorage.getItem(USERS)).toBe(text);
});

it.each([["an object", '{"id":"u1"}'], ["a word", '"hello"']])("a list that is %s counts as unread, and opening ESSA doesn't fail", async (_name, text) => {
  localStorage.setItem(USERS, text);
  expect(listUsers()).toEqual([]);
  await signUp("new@example.test", "New", PASSWORD);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(kept()).toEqual([text]);
});

it("one broken row: the other account still opens, and the row stays through later changes", async () => {
  await signUp("maya@example.test", "Maya", PASSWORD);
  const broken = { id: 7, wrappedDekPassword: "half a key" };
  localStorage.setItem(USERS, JSON.stringify([null, ...JSON.parse(localStorage.getItem(USERS)!), broken]));
  const r = await signIn("maya@example.test", PASSWORD);
  expect(r.ok).toBe(true);
  updateProfile(listUsers()[0].id, "Maya N");
  expect(listUsers().map((u) => u.name)).toEqual(["Maya N"]);
  const rows = JSON.parse(localStorage.getItem(USERS)!) as unknown[];
  expect(rows).toHaveLength(3);
  expect(rows).toContainEqual(broken);
});

it("a device with no list, or an empty one, signs up without a question", async () => {
  expect((await signUp("a@example.test", "A", PASSWORD)).ok).toBe(true);
  localStorage.setItem(USERS, "[]");
  expect((await signUp("b@example.test", "B", PASSWORD)).ok).toBe(true);
  expect(ask).not.toHaveBeenCalled();
  expect(kept()).toEqual([]);
});

it("Delete account leaves the kept list while another account's data is here, and removes it with the last", async () => {
  const { id, text } = await brokenList();
  await signUp("new@example.test", "New", PASSWORD);
  await deleteAccount(listUsers()[0].id);
  expect(kept()).toEqual([text]);
  localStorage.removeItem(`essa_data_${id}`);
  await signUp("last@example.test", "Last", PASSWORD);
  await deleteAccount(listUsers()[0].id);
  expect(kept()).toEqual([]);
});
