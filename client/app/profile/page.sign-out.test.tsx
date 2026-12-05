// TODO 142 (AUDIT 2.4.190; plan B, owner-approved): Profile's Sign out goes through the same function as Home's. It can't see
// Home's pending upload, so it asks this device's record of its last backup, with the copy stored here.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import type { LocalFinancials } from "../../lib/localData";

const SESSION = { userId: "u1", email: "u1@example.com", name: "U One" };
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
const signOut = vi.fn();
let sessionOk = true;
vi.mock("../../lib/auth", () => ({
  getSession: () => SESSION, hasValidSession: () => sessionOk, signOut: () => signOut(), updateProfile: vi.fn(),
  deleteAccount: vi.fn(), ensureFirstUserIsAdmin: vi.fn(), regenerateRecoveryCode: vi.fn(),
}));
const push = vi.fn();
const mergeAndPush = vi.fn();
const mergeStored = vi.fn();
vi.mock("../../lib/syncService", () => ({
  pushToServer: (...a: unknown[]) => push(...a), mergeAndPush: (...a: unknown[]) => mergeAndPush(...a), recordMergeStored: (...a: unknown[]) => mergeStored(...a),
  pullFromServer: vi.fn(), getLastSyncTime: () => null, confirmOverwriteIfNeeded: vi.fn(async () => true),
  buildMergeNoticeText: () => ({ text: "", showReviewLink: false }), applyBackupChoice: vi.fn(),
}));
vi.mock("../../lib/analytics", () => ({ isAnalyticsOptedIn: () => false, setAnalyticsOptIn: vi.fn() }));

import ProfilePage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, saveData, loadData } from "../../lib/localData";
import { saveSeen } from "../../lib/syncSeen";
import { activateSessionKey } from "../../lib/crypto";
import { markSyncRefused, isSyncRefused } from "../../lib/syncRefused";

const S1 = "Backing up your last changes before you sign out.";
const S3 = "Your last changes couldn't be backed up. They stay only on this device until you sign in here again.";
const S8 = "Your last changes couldn't be backed up: the server didn't accept this device's password, which may have been changed on another device. They stay only on this device until you sign in here with the new password.";
const BACKED_UP = { ...DEFAULT_DATA, income: 3000, syncChoice: { enabled: true, decidedAt: "2026-09-28T12:00:00.000Z" } } as LocalFinancials;
const CHANGED = { ...BACKED_UP, income: 3100 } as LocalFinancials;

beforeEach(async () => {
  localStorage.clear(); sessionStorage.clear();
  activateSessionKey(new Uint8Array(32).fill(7));
  signOut.mockReset(); ROUTER.push.mockReset(); ROUTER.replace.mockReset(); push.mockReset(); mergeAndPush.mockReset(); mergeStored.mockReset();
  sessionOk = true;
  await saveSeen("u1", BACKED_UP);
});
afterEach(() => { cleanup(); });

const wait = (ms = 120) => act(() => new Promise((r) => setTimeout(r, ms)));
async function pressSignOut(stored: LocalFinancials | null) {
  if (stored) await saveData(stored, "u1"); else localStorage.setItem("essa_data_u1", "not a record");
  render(<ThemeProvider><ProfilePage /></ThemeProvider>);
  await wait();
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await wait();
}
const expectIn = () => { expect(signOut).not.toHaveBeenCalled(); expect(ROUTER.push).not.toHaveBeenCalled(); };
const expectOut = () => { expect(signOut).toHaveBeenCalledTimes(1); expect(ROUTER.push.mock.calls).toEqual([["/sign-in"]]); };

it("nothing changed since the last backup: out at once", async () => {
  await pressSignOut(BACKED_UP);
  expectOut();
  expect(push).not.toHaveBeenCalled();
});

it("backup off: out at once, whatever changed", async () => {
  await pressSignOut({ ...CHANGED, syncChoice: { enabled: false, decidedAt: "2026-09-28T12:00:00.000Z" } });
  expectOut();
  expect(push).not.toHaveBeenCalled();
});

it("data that can't be opened: out at once", async () => {
  await pressSignOut(null);
  expectOut();
  expect(push).not.toHaveBeenCalled();
});

it("a change not backed up: the dialog, the upload of the stored copy, then out", async () => {
  let answer: (r: unknown) => void = () => {};
  push.mockImplementation(() => new Promise((r) => { answer = r; }));
  await pressSignOut(CHANGED);
  expect(screen.getByRole("dialog", { name: S1 })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Session", hidden: true }).closest("[inert]")).not.toBeNull();
  expect(push).toHaveBeenCalledTimes(1);
  expect(push.mock.calls[0][0]).toBe("u1@example.com");
  expect(push.mock.calls[0][1].income).toBe(3100);
  expectIn();
  await act(async () => { answer({ ok: true, syncedAt: "x" }); });
  await wait(30);
  expectOut();
});

it("another device's changes: merged and uploaded, not stored here, then out", async () => {
  push.mockResolvedValue({ ok: false, conflict: true, error: "x" });
  mergeAndPush.mockResolvedValue({ ok: true, syncedAt: "x", mergedData: { ...CHANGED, income: 1 } });
  await pressSignOut(CHANGED);
  expectOut();
  expect(mergeAndPush.mock.calls[0][1].income).toBe(3100);
  expect((await loadData("u1")).income).toBe(3100);
  expect(mergeStored).not.toHaveBeenCalled();
});

it("it fails: B-S3; staying leaves the page as it was, and the change here", async () => {
  push.mockResolvedValue({ ok: false, error: "x" });
  await pressSignOut(CHANGED);
  expect(screen.getByRole("dialog", { name: S3 })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.querySelectorAll("[inert]")).toHaveLength(0);
  expectIn();
  expect((await loadData("u1")).income).toBe(3100);
  expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
});

it("it fails: Sign out now goes, with the change kept here", async () => {
  push.mockResolvedValue({ ok: false, error: "x" });
  await pressSignOut(CHANGED);
  fireEvent.click(screen.getByRole("button", { name: "Sign out now" }));
  expectOut();
  expect((await loadData("u1")).income).toBe(3100);
});

// TODO 149 (F2): Profile said nothing and signed out at once; now B-S8 when something isn't backed up.
it("refused before, a change not backed up: B-S8, with no request; Sign out now goes, the change kept here", async () => {
  markSyncRefused("u1");
  await pressSignOut(CHANGED);
  expect(screen.getByRole("dialog", { name: S8 })).toBeTruthy();
  expect(screen.queryByText(S1)).toBeNull();
  expect(push).not.toHaveBeenCalled();
  expectIn();
  fireEvent.click(screen.getByRole("button", { name: "Sign out now" }));
  expectOut();
  expect((await loadData("u1")).income).toBe(3100);
});

it("refused before, Stay: the page as it was, and no request", async () => {
  markSyncRefused("u1");
  await pressSignOut(CHANGED);
  fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  await wait(200);
  expect(push).not.toHaveBeenCalled();
  expectIn();
});

it("refused before, nothing changed since the last backup: out at once, as before", async () => {
  markSyncRefused("u1");
  await pressSignOut(BACKED_UP);
  expectOut();
  expect(push).not.toHaveBeenCalled();
});

it("refused by the sign-out's upload: B-S8, one request; Stay, then Sign out: B-S8 again, with no request", async () => {
  push.mockResolvedValue({ ok: false, credentialsRefused: true, error: "x" });
  await pressSignOut(CHANGED);
  expect(screen.getByRole("dialog", { name: S8 })).toBeTruthy();
  expect(isSyncRefused("u1")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await wait();
  expect(screen.getByRole("dialog", { name: S8 })).toBeTruthy();
  expect(push).toHaveBeenCalledTimes(1);
  expectIn();
});

it("the forced sign-out (a session without its key) is as before: at once, with no upload", async () => {
  sessionOk = false;
  await saveData(CHANGED, "u1");
  render(<ThemeProvider><ProfilePage /></ThemeProvider>);
  await wait();
  expect(signOut).toHaveBeenCalledTimes(1);
  expect(ROUTER.replace).toHaveBeenCalledWith("/sign-in");
  expect(push).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
});
