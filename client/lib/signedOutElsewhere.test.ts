// docs/plans/other-devices-sign-out.md: which refused devices are signed out, and what goes and stays.
import { it, expect, vi, beforeEach } from "vitest";
import { signUp, signIn, getSession, hasValidSession } from "./auth";
import { getSyncToken } from "./crypto";
import { signOutRefusedDevice, takeSignedOutNote } from "./signedOutElsewhere";
import { markSyncRefused, markBackupSealedElsewhere, isSyncRefused } from "./syncRefused";
import { recordSyncTime } from "./syncService";
import { saveData, loadData, DEFAULT_DATA } from "./localData";

const EMAIL = "maya@example.test";
const PW = "correct horse battery";
beforeEach(async () => {
  localStorage.clear(); sessionStorage.clear();
  await signUp(EMAIL, "Maya", PW);
  await signIn(EMAIL, PW);
  await saveData({ ...DEFAULT_DATA, income: 4321 }, getSession()!.userId);
  recordSyncTime(getSession()!.userId, "2026-12-29T08:00:00.000Z");
});

it("signs out, says for whom once, and keeps the data: the old password opens it again, with backup still stopped", async () => {
  const s = getSession()!;
  markSyncRefused(s.userId);
  expect(signOutRefusedDevice(s)).toBe(true);
  expect(getSession()).toBeNull();
  expect(hasValidSession()).toBe(false);
  expect(getSyncToken()).toBeNull();
  expect(takeSignedOutNote()).toBe(EMAIL);
  expect(takeSignedOutNote()).toBeNull();
  const fetched = vi.fn();
  vi.stubGlobal("fetch", fetched);
  expect((await signIn(EMAIL, PW)).ok).toBe(true);
  vi.unstubAllGlobals();
  expect(fetched).not.toHaveBeenCalled(); // so the old password can't be refused again and again
  expect((await loadData(s.userId)).income).toBe(4321);
  expect(isSyncRefused(s.userId)).toBe(true);
});

it.each([
  ["that never synced", (id: string) => { markSyncRefused(id); localStorage.removeItem(`essa_last_sync_${id}`); }],
  ["stopped only for an encrypted copy", (id: string) => markBackupSealedElsewhere(id)],
  ["whose stop couldn't be kept", () => {}],
])("a device %s stays signed in", (_name, before) => {
  const s = getSession()!;
  before(s.userId);
  expect(signOutRefusedDevice(s)).toBe(false);
  expect(getSession()).toEqual(s);
  expect(takeSignedOutNote()).toBeNull();
});
