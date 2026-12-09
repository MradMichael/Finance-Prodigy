// Session 8, item 6 (wording approved and merged, session 9): Profile → Push to
// database, when the server took the push but this device couldn't record its
// time. It used to say "✗ Could not reach server. Is it running?".
// TODO 153 (owner, 2026-12-09): Push is gone. The upload Profile still makes by
// hand is Merge's with no backup (D2); the same honesty, there. (Push's ordinary
// case is gone with it: page.push-removed.test.tsx has Merge's.)
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import type { LocalFinancials } from "../../lib/localData";
import { PUSH_NOT_RECORDED } from "../../lib/storageNotices";

const SESSION = { userId: "u1", email: "u1@example.com", name: "U One" };
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("../../lib/auth", () => ({
  getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn(), updateProfile: vi.fn(),
  deleteAccount: vi.fn(), ensureFirstUserIsAdmin: vi.fn(), regenerateRecoveryCode: vi.fn(),
}));
let pushResult: Record<string, unknown>;
let pullResult: Record<string, unknown>;
vi.mock("../../lib/syncService", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../lib/syncService")>();
  return {
    pushToServer: vi.fn(async () => pushResult), pullFromServer: vi.fn(async () => pullResult), getLastSyncTime: () => null, confirmOverwriteIfNeeded: vi.fn(async () => true),
    recordRestoreStored: real.recordRestoreStored, FIRST_PUSH_BASE: real.FIRST_PUSH_BASE,
    mergeAndPush: vi.fn(), recordMergeStored: vi.fn(), buildMergeNoticeText: real.buildMergeNoticeText, applyBackupChoice: vi.fn(),
  };
});
vi.mock("../../lib/analytics", () => ({ isAnalyticsOptedIn: () => false, setAnalyticsOptIn: vi.fn() }));

import ProfilePage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, saveData } from "../../lib/localData";
import { activateSessionKey } from "../../lib/crypto";

beforeEach(async () => {
  localStorage.clear(); sessionStorage.clear();
  activateSessionKey(new Uint8Array(32).fill(7));
  await saveData({ ...DEFAULT_DATA, income: 3000 } as LocalFinancials, "u1");
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("Merge with no backup: the server took this device's copy, whose time this device couldn't record: uploaded, and storage named as the problem", async () => {
  await saveData({ ...DEFAULT_DATA, income: 3000, syncChoice: { enabled: true, decidedAt: "2026-12-01T09:00:00.000Z" } } as LocalFinancials, "u1");
  const { mergeAndPush } = await import("../../lib/syncService");
  vi.mocked(mergeAndPush).mockResolvedValue({ ok: false, error: "No data on server yet.", notFound: true });
  pushResult = { ok: true, syncedAt: "2026-10-08T09:01:00.000Z", notRecorded: true };
  render(<ThemeProvider><ProfilePage /></ThemeProvider>);
  fireEvent.click(await screen.findByRole("button", { name: /⇄ Merge/ }));
  expect(await screen.findByText("✓ There was no backup on the server, so this device's copy is now your backup. " + PUSH_NOT_RECORDED)).toBeTruthy();
  expect(screen.queryByText(/Could not reach server/)).toBeNull();
});

// Session 9 (owner): Profile → Pull, when the server answered but this device
// couldn't note when. Session 10: the restore records the time once the copy
// is stored, so it's that write that fails here; and the sentence is the
// owner's (session 10), pinned here as shown.
it("a pull the server answered, whose time this device couldn't note: restored, and it says so, not 'Could not reach server'", async () => {
  pullResult = { ok: true, data: { ...DEFAULT_DATA, income: 4000 }, syncedAt: "2026-10-08T09:02:00.000Z", hasRecoveryCode: true };
  const realSetItem = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
    if (k === "essa_last_sync_u1") throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    return realSetItem.call(this, k, v);
  });
  render(<ThemeProvider><ProfilePage /></ThemeProvider>);
  fireEvent.click(await screen.findByRole("button", { name: /Restore from database/ }));
  expect(await screen.findByText("✓ Data restored from database. This device couldn't note when this restore happened; the restored data is in place. Reloading…")).toBeTruthy();
  expect(screen.queryByText(/Could not reach server/)).toBeNull();
});

it("an ordinary pull says what it said", async () => {
  pullResult = { ok: true, data: { ...DEFAULT_DATA, income: 4000 }, syncedAt: "2026-10-08T09:02:00.000Z", hasRecoveryCode: true };
  render(<ThemeProvider><ProfilePage /></ThemeProvider>);
  fireEvent.click(await screen.findByRole("button", { name: /Restore from database/ }));
  expect(await screen.findByText("✓ Data restored from database. Reloading…")).toBeTruthy();
});
