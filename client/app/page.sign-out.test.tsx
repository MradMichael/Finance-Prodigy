// TODO 142 (AUDIT 2.4.190; plan B, owner-approved): Home's Sign out, on the real page. A change not yet backed up is uploaded
// first, in a dialog that blocks the page; while it shows, the fetch and the retry wait, so nothing else changes the account.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, cleanup } from "@testing-library/react";
import type { LocalFinancials, StoredTransaction } from "../lib/localData";

const SESSION = { userId: "u1", email: "u1@example.com", name: "U One" };
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
const signOut = vi.fn();
vi.mock("../lib/auth", () => ({ getSession: () => SESSION, hasValidSession: () => true, signOut: () => signOut() }));
let seed: LocalFinancials;
const saved: LocalFinancials[] = [];
vi.mock("../lib/localData", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/localData")>();
  return { ...actual, loadData: vi.fn(async () => seed), saveData: vi.fn(async (d: LocalFinancials) => { saved.push(d); }) };
});
// What this device last recorded as backed up: the opened copy, unless a test says otherwise.
let seenIs: (d: { seed: LocalFinancials; now: LocalFinancials }) => LocalFinancials;
const seenSaved = vi.fn(async () => {});
vi.mock("../lib/syncSeen", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/syncSeen")>();
  return { ...actual, saveSeen: () => seenSaved(), loadSeen: vi.fn(async () => actual.seenOf(seenIs({ seed, now: saved.at(-1) ?? seed }))) };
});
vi.mock("../lib/clashNotice", () => ({ takeUnseenClashes: vi.fn(async () => []) }));
const push = vi.fn();
const mergeAndPush = vi.fn();
let fetchImpl: (email: string, local: () => LocalFinancials | null) => Promise<unknown>;
const fetchAndMerge = vi.fn((e: string, l: () => LocalFinancials | null) => fetchImpl(e, l));
const mergeStored = vi.fn(async () => {});
vi.mock("../lib/syncService", () => ({
  fetchAndMerge: (e: string, l: () => LocalFinancials | null) => fetchAndMerge(e, l),
  pullFromServer: vi.fn(async () => ({ ok: false, error: "none" })),
  pushToServer: (...a: unknown[]) => push(...a),
  mergeAndPush: (...a: unknown[]) => mergeAndPush(...a),
  recordMergeStored: () => mergeStored(),
  buildMergeNoticeText: () => ({ text: "", showReviewLink: false }),
  NEWER_BACKUP_MESSAGE: "newer", hasAutoPulled: () => true, markAutoPulled: vi.fn(), getLastSyncTime: () => "2026-10-05T08:00:00.000Z",
  checkEmailExists: vi.fn(async () => true), applyBackupChoice: vi.fn(), recordRestoreStored: vi.fn(() => true),
}));

import Home from "./page";
import { DEFAULT_DATA, cycleStartDayOf } from "../lib/localData";
import { computeDashboard } from "../lib/computeDashboard";
import { currentCycleKey, calendarKeyForDate } from "../lib/period";
import { markSyncRefused, isSyncRefused } from "../lib/syncRefused";

const S1 = "Backing up your last changes before you sign out.";
const S3 = "Your last changes couldn't be backed up. They stay only on this device until you sign in here again.";
const ON = { enabled: true, decidedAt: "2026-09-28T12:00:00.000Z" };
const OK = { ok: true, syncedAt: "2026-10-07T19:00:00.000Z" };
const FAIL = { ok: false, error: "The server had a problem (error 503). Try again in a minute." };

/** Data whose monthly snapshots are already current, so opening writes nothing. */
function settled(extra: Partial<LocalFinancials> = {}): LocalFinancials {
  const base = { ...DEFAULT_DATA, income: 3000, syncChoice: ON, ...extra } as LocalFinancials;
  const dash = computeDashboard(base);
  const now = new Date();
  const cycle = currentCycleKey(now, cycleStartDayOf(base));
  return {
    ...base,
    netWorthHistory: [{ ym: calendarKeyForDate(now), value: dash.netWorth.total, leftOut: dash.notCounted.netWorthEntries }], // TODO 152, PR B3b: the key, as an updated build stores it
    incomeHistory: [{ ym: cycle, value: base.income }],
    lbpRateHistory: [{ ym: cycle, value: base.lbpRate }],
    budgetRuleHistory: [{ ym: cycle, ...dash.budgetTargetPct }],
  } as LocalFinancials;
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  seed = settled();
  saved.length = 0;
  seenIs = ({ seed: s }) => s;
  push.mockReset(); mergeAndPush.mockReset(); signOut.mockReset(); ROUTER.push.mockReset(); fetchAndMerge.mockClear(); seenSaved.mockClear(); mergeStored.mockClear();
  push.mockResolvedValue(OK);
  fetchImpl = async (_e, local) => ({ ok: true, mergedData: local(), serverCopy: local(), localChanged: false, serverBehind: false, addedFromServer: 0, conflictDetails: [], clashes: [], nonTransactionDivergence: [], replacedCloses: [], firstSync: false, closedEdits: [] });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function open() {
  render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 10000 });
  await pass(50);
}
function edit() {
  fireEvent.click(screen.getByRole("button", { name: "Wishlist" }));
  fireEvent.change(document.getElementById("wish-name")!, { target: { value: "Amber stool" } });
  fireEvent.change(document.getElementById("wish-price")!, { target: { value: "22.15" } });
  fireEvent.click(screen.getByRole("button", { name: "+ Add to wishlist" }));
}
async function pressSignOut() {
  fireEvent.click(screen.getByRole("button", { name: /account menu/i }));
  fireEvent.click(screen.getByRole("menuitem", { name: /Sign out/ }));
  await pass(60);
}
/** Uploads that answer when told to. */
function uploads(mock = push) {
  const answer: ((r: unknown) => void)[] = [];
  mock.mockImplementation(() => new Promise((r) => { answer.push(r); }));
  return async (n: number, r: unknown) => { await act(async () => { answer[n](r); await vi.advanceTimersByTimeAsync(30); }); };
}
const dialog = () => screen.queryByRole("dialog");
const expectIn = () => { expect(signOut).not.toHaveBeenCalled(); expect(ROUTER.push).not.toHaveBeenCalled(); };
const expectOut = () => { expect(signOut).toHaveBeenCalledTimes(1); expect(ROUTER.push.mock.calls).toEqual([["/sign-in"]]); };
const wishes = (d: LocalFinancials) => (d.wishlist ?? []).map((w) => w.name);

describe("out at once, as before", () => {
  it("nothing changed since the last backup", async () => {
    await open();
    await pressSignOut();
    expectOut();
    expect(dialog()).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it("a change already backed up", async () => {
    await open();
    edit();
    await pass(3000);
    expect(push).toHaveBeenCalledTimes(1);
    seenIs = ({ now }) => now;
    await pressSignOut();
    expectOut();
    expect(dialog()).toBeNull();
  });

  // Undecided can't be reached here: its question blocks the page (lib/signOutBackup.test.ts has it).
  it("backup off, with a change pending", async () => {
    seed = settled({ syncChoice: { enabled: false, decidedAt: "2026-09-28T12:00:00.000Z" } });
    await open();
    edit();
    await pressSignOut();
    expectOut();
    expect(dialog()).toBeNull();
    await pass(60_000);
    expect(push).not.toHaveBeenCalled();
  });

  it("backup stopped on this device (refused credentials), with a change pending", async () => {
    markSyncRefused("u1");
    await open();
    edit();
    await pressSignOut();
    expectOut();
    expect(push).not.toHaveBeenCalled();
  });

  it("backup stopped on this page (a backup from newer code), with a change pending", async () => {
    fetchImpl = async () => ({ ok: false, newerVersion: true });
    await open();
    await pass(200);
    edit();
    await pressSignOut();
    expectOut();
    expect(push).not.toHaveBeenCalled();
  });
});

describe("a change not yet backed up", () => {
  it("the dialog, the upload with the change in it, then out; the 2.5-second upload doesn't come too", async () => {
    await open();
    edit();
    const answer = uploads();
    await pressSignOut();
    expect(screen.getByRole("dialog", { name: S1 })).toBeTruthy();
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0][0]).toBe("u1@example.com");
    expect(wishes(push.mock.calls[0][1])).toEqual(["Amber stool"]);
    expectIn();
    await pass(5000);
    expect(push).toHaveBeenCalledTimes(1);
    await answer(0, OK);
    expectOut();
  });

  // edit() returns with the change still being saved; after a moment it's saved, and its 2.5-second upload is pending.
  it.each([["a change still being saved", 0], ["a pending upload", 100]])("only the page knows, by %s (the fingerprints don't cover everything): it's uploaded too, once", async (_, ms) => {
    seenIs = ({ now }) => now;
    await open();
    edit();
    if (ms) await pass(ms);
    const answer = uploads();
    await pressSignOut();
    expect(screen.getByRole("dialog", { name: S1 })).toBeTruthy();
    await pass(5000);
    await answer(0, OK);
    expectOut();
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("only the page's failed upload says so", async () => {
    seenIs = ({ now }) => now;
    push.mockResolvedValue(FAIL);
    await open();
    edit();
    await pass(3000);
    expect(push).toHaveBeenCalledTimes(1);
    const answer = uploads();
    await pressSignOut();
    expect(screen.getByRole("dialog", { name: S1 })).toBeTruthy();
    await answer(0, OK);
    expectOut();
  });

  it("while it shows, the page is blocked", async () => {
    await open();
    edit();
    uploads();
    await pressSignOut();
    const blocked = (el: Element | null) => !!el?.closest("[inert]");
    expect(blocked(document.getElementById("wish-name"))).toBe(true);
    for (const b of Array.from(document.querySelectorAll("button, input, select, a[href]"))) {
      if (!dialog()!.contains(b)) expect(blocked(b), (b as HTMLElement).outerHTML.slice(0, 80)).toBe(true);
    }
    expect(blocked(dialog())).toBe(false);
  });

  it("while it shows, the fetch waits; it runs once the person stays, even within its minute", async () => {
    await open();
    await waitFor(() => expect(fetchAndMerge).toHaveBeenCalledTimes(1));
    edit();
    uploads();
    await pressSignOut();
    await pass(70_000); // past the fetch's once-a-minute limit (and the dialog is at B-S3)
    fireEvent(window, new Event("focus"));
    fireEvent(document, new Event("visibilitychange"));
    await pass(100);
    expect(fetchAndMerge).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
    await pass(50);
    expect(fetchAndMerge).toHaveBeenCalledTimes(2);
  });

  it("a fetch already on its way when Sign out is pressed changes nothing while it shows, and comes again on staying", async () => {
    let land: () => void = () => {};
    const copies: (LocalFinancials | null)[] = [];
    fetchImpl = async (_e, local) => {
      await new Promise<void>((r) => { land = r; });
      const l = local();
      copies.push(l);
      return l === null ? { ok: true, skipped: true } : { ok: true, mergedData: { ...l, transactions: [{ id: "other" } as StoredTransaction] }, serverCopy: l, localChanged: true, serverBehind: false, addedFromServer: 1, conflictDetails: [], clashes: [], nonTransactionDivergence: [], replacedCloses: [], firstSync: false, closedEdits: [] };
    };
    await open();
    edit();
    await pass(100);
    const before = saved.length;
    uploads();
    await pressSignOut();
    await act(async () => { land(); await vi.advanceTimersByTimeAsync(50); });
    expect(copies).toEqual([null]);
    expect(saved).toHaveLength(before);
    fireEvent.keyDown(document, { key: "Escape" });
    await pass(50);
    expect(fetchAndMerge).toHaveBeenCalledTimes(2);
  });

  it("while it shows, the retry waits: the timed ones and the one when the connection returns", async () => {
    push.mockResolvedValue(FAIL);
    await open();
    edit();
    await pass(3000);
    expect(push).toHaveBeenCalledTimes(1);
    push.mockClear();
    uploads();
    await pressSignOut();
    expect(push).toHaveBeenCalledTimes(1); // the sign-out's own
    fireEvent(window, new Event("online"));
    await pass(100);
    expect(push).toHaveBeenCalledTimes(1);
    await pass(120_000); // the sign-out's second try at 15 s; the 1-minute retry would be a third
    expect(push).toHaveBeenCalledTimes(2);
  });

  it("another device's changes: merged and uploaded, nothing stored or recorded here, then out", async () => {
    push.mockResolvedValue({ ok: false, conflict: true, error: "x" });
    mergeAndPush.mockResolvedValue({ ok: true, syncedAt: "x", mergedData: { ...seed, income: 1 } });
    await open();
    edit();
    await pass(50);
    const before = saved.length;
    await pressSignOut();
    expectOut();
    expect(wishes(mergeAndPush.mock.calls[0][1])).toEqual(["Amber stool"]);
    expect(saved).toHaveLength(before);
    expect(mergeStored).not.toHaveBeenCalled();
    expect(seenSaved).not.toHaveBeenCalledWith("u1", expect.objectContaining({ income: 1 }));
  });

  it("it fails: B-S3; Sign out now goes, with the change kept here", async () => {
    await open();
    edit();
    await pass(50);
    push.mockResolvedValue(FAIL);
    await pressSignOut();
    expect(screen.getByRole("dialog", { name: S3 })).toBeTruthy();
    expectIn();
    fireEvent.click(screen.getByRole("button", { name: "Sign out now" }));
    expectOut();
    expect(wishes(saved.at(-1)!)).toEqual(["Amber stool"]);
    await pass(60_000);
    expect(push).toHaveBeenCalledTimes(1);
  });
});

describe("staying signed in", () => {
  it("the page works again, and the change is uploaded as any is, 2.5 seconds later", async () => {
    await open();
    edit();
    push.mockResolvedValue(FAIL);
    await pressSignOut();
    fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
    expect(dialog()).toBeNull();
    expect(document.querySelectorAll("[inert]")).toHaveLength(0);
    expect(push).toHaveBeenCalledTimes(1);
    push.mockResolvedValue(OK);
    await pass(3000);
    expect(push).toHaveBeenCalledTimes(2);
    expect(wishes(push.mock.calls[1][1])).toEqual(["Amber stool"]);
    expectIn();
  });

  it("an edit made just after staying is in that upload, and there's one", async () => {
    await open();
    edit();
    push.mockResolvedValue(FAIL);
    await pressSignOut();
    fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
    push.mockResolvedValue(OK);
    fireEvent.change(document.getElementById("wish-name")!, { target: { value: "Blue lamp" } });
    fireEvent.change(document.getElementById("wish-price")!, { target: { value: "9" } });
    fireEvent.click(screen.getByRole("button", { name: "+ Add to wishlist" }));
    await pass(6000);
    expect(push).toHaveBeenCalledTimes(2);
    expect(wishes(push.mock.calls[1][1]).sort()).toEqual(["Amber stool", "Blue lamp"]);
  });

  it("it landed while the person was staying: no second upload", async () => {
    await open();
    edit();
    const answer = uploads();
    await pressSignOut();
    fireEvent.keyDown(document, { key: "Escape" });
    seenIs = ({ now }) => now;
    await answer(0, OK);
    await pass(5000);
    expect(push).toHaveBeenCalledTimes(1);
    expectIn();
  });

  it("what wasn't in the fingerprints is uploaded too, unless it landed", async () => {
    seenIs = ({ now }) => now;
    await open();
    edit();
    push.mockResolvedValue(FAIL);
    await pressSignOut();
    fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
    push.mockResolvedValue(OK);
    await pass(3000);
    expect(push).toHaveBeenCalledTimes(2);
  });

  it("nothing is uploaded on staying when nothing was pending but the sign-out's check", async () => {
    await open();
    edit();
    await pass(3000);
    expect(push).toHaveBeenCalledTimes(1);
    const answer = uploads();
    await pressSignOut(); // behind by the record (the test keeps it at the opened copy)
    expect(push).toHaveBeenCalledTimes(2);
    await answer(0, FAIL);
    seenIs = ({ now }) => now;
    fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
    await pass(5000);
    expect(push).toHaveBeenCalledTimes(2);
  });

  it("refused credentials found by the sign-out's upload: the page says so and asks no more", async () => {
    await open();
    edit();
    push.mockResolvedValue({ ok: false, credentialsRefused: true, error: "x" });
    await pressSignOut();
    expect(screen.getByRole("dialog", { name: S3 })).toBeTruthy();
    expect(isSyncRefused("u1")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
    await pass(10_000);
    expect(push).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Backup has stopped on this device/)).toBeTruthy();
  });
});
