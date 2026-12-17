// TODO 142 (AUDIT 2.4.190; plan B, owner-approved): Home's Sign out, on the real page. A change not yet backed up is uploaded
// first, in a dialog that blocks the page; while it shows, the fetch and the retry wait, so nothing else changes the account.
// TODO 149 (owner-decided 2026-12-01): the sign-out's upload landing clears the page's "aren't backed up yet" notice and its
// retries; a refused password is said (B-S8), found before or by the sign-out, and never asked again.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, cleanup, within } from "@testing-library/react";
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
import { RELEASES, SEEN_KEY } from "../lib/whatsNew";
import { DEFAULT_DATA, cycleStartDayOf } from "../lib/localData";
import { computeDashboard } from "../lib/computeDashboard";
import { currentCycleKey, calendarKeyForDate } from "../lib/period";
import { markSyncRefused, isSyncRefused } from "../lib/syncRefused";

const S1 = "Backing up your last changes before you sign out.";
const S3 = "Your last changes couldn't be backed up. They stay only on this device until you sign in here again.";
const S7 = "Your last changes are backed up.";
const S8 = "Your last changes couldn't be backed up: the server didn't accept this device's password, which may have been changed on another device. They stay only on this device until you sign in here with the new password.";
const STOPPED = /Backup has stopped on this device/;
const NOTICE = /Your latest changes aren.t backed up yet/;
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
  localStorage.setItem(SEEN_KEY, RELEASES[0].id); // What's new already seen: these tests are about other notices
  seed = settled();
  saved.length = 0;
  seenIs = ({ seed: s }) => s;
  push.mockReset(); mergeAndPush.mockReset(); signOut.mockReset(); ROUTER.push.mockReset(); fetchAndMerge.mockClear(); seenSaved.mockClear(); mergeStored.mockClear();
  push.mockResolvedValue(OK);
  fetchImpl = async (_e, local) => ({ ok: true, mergedData: local(), serverCopy: local(), localChanged: false, serverBehind: false, addedFromServer: 0, conflictDetails: [], clashes: [], nonTransactionDivergence: [], replacedCloses: [], firstSync: false, closedEdits: [] });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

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

  // TODO 149 (F2): with a change pending, it was out at once with nothing said; now B-S8 (below). Nothing pending: as before.
  it("backup stopped on this device (refused credentials), nothing changed since the last backup", async () => {
    markSyncRefused("u1");
    await open();
    await pressSignOut();
    expectOut();
    expect(dialog()).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it("backup off, with an old refusal kept here and a change pending", async () => {
    seed = settled({ syncChoice: { enabled: false, decidedAt: "2026-09-28T12:00:00.000Z" } });
    markSyncRefused("u1");
    await open();
    edit();
    await pressSignOut();
    expectOut();
    expect(dialog()).toBeNull();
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

  // TODO 149 (F3): was B-S3, with a "Try again" that couldn't work.
  it("refused credentials found by the sign-out's upload: B-S8; the page says so and asks no more; Sign out again: B-S8, with no request", async () => {
    await open();
    edit();
    push.mockResolvedValue({ ok: false, credentialsRefused: true, error: "x" });
    await pressSignOut();
    expect(screen.getByRole("dialog", { name: S8 })).toBeTruthy();
    expect(isSyncRefused("u1")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
    await pass(10_000);
    expect(push).toHaveBeenCalledTimes(1);
    expect(screen.getByText(STOPPED)).toBeTruthy();
    await pressSignOut();
    expect(screen.getByRole("dialog", { name: S8 })).toBeTruthy();
    expect(push).toHaveBeenCalledTimes(1);
    expectIn();
  });

  it("refused by the sign-out's upload where storage can't keep the mark: the page stops all the same, one request in all", async () => {
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.startsWith("essa_sync_refused_")) throw new Error("QuotaExceededError");
      setItem.call(this, k, v);
    });
    await open();
    edit();
    push.mockResolvedValue({ ok: false, credentialsRefused: true, error: "x" });
    await pressSignOut();
    expect(screen.getByRole("dialog", { name: S8 })).toBeTruthy();
    expect(isSyncRefused("u1")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
    await pass(10_000);
    expect(screen.getByText(STOPPED)).toBeTruthy();
    edit();
    await pass(10_000);
    expect(push).toHaveBeenCalledTimes(1);
    await pressSignOut();
    expect(screen.getByRole("dialog", { name: S8 })).toBeTruthy();
    expect(push).toHaveBeenCalledTimes(1);
  });
});

describe("TODO 149 (F2): refused before, with a change not backed up", () => {
  it("B-S8, with no Backing up and no request; the page's own notice is there; Sign out now goes, the change kept here", async () => {
    markSyncRefused("u1");
    await open();
    edit();
    await pass(50);
    await pressSignOut();
    expect(screen.getByRole("dialog", { name: S8 })).toBeTruthy();
    expect(screen.queryByText(S1)).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByText(STOPPED)).toBeTruthy();
    expectIn();
    fireEvent.click(screen.getByRole("button", { name: "Sign out now" }));
    expectOut();
    expect(wishes(saved.at(-1)!)).toEqual(["Amber stool"]);
    await pass(60_000);
    expect(push).not.toHaveBeenCalled();
  });

  it("Stay: the page works again, its notice is there, and nothing is uploaded", async () => {
    markSyncRefused("u1");
    await open();
    edit();
    await pass(50);
    await pressSignOut();
    fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
    expect(dialog()).toBeNull();
    expect(document.querySelectorAll("[inert]")).toHaveLength(0);
    expect(screen.getByText(STOPPED)).toBeTruthy();
    await pass(60_000);
    expect(push).not.toHaveBeenCalled();
    expectIn();
  });

  it("found by the page's own upload where storage can't keep the mark: B-S8 all the same, with no request", async () => {
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.startsWith("essa_sync_refused_")) throw new Error("QuotaExceededError");
      setItem.call(this, k, v);
    });
    push.mockResolvedValue({ ok: false, credentialsRefused: true, error: "x" });
    await open();
    edit();
    await pass(3000);
    expect(push).toHaveBeenCalledTimes(1);
    expect(screen.getByText(STOPPED)).toBeTruthy();
    expect(isSyncRefused("u1")).toBe(false);
    await pressSignOut();
    expect(screen.getByRole("dialog", { name: S8 })).toBeTruthy();
    expect(push).toHaveBeenCalledTimes(1);
    expectIn();
  });
});

describe("TODO 149 (D): Home's \"aren't backed up yet\" notice and its retries, after the sign-out's upload", () => {
  /** A change whose upload failed (the notice up, the retries at 1, 5 and 15 minutes armed), then Sign out: B-S3 with both tries out. */
  async function failedThenB3() {
    push.mockResolvedValue(FAIL);
    await open();
    edit();
    await pass(3000);
    expect(screen.getByText(NOTICE)).toBeTruthy();
    expect(push).toHaveBeenCalledTimes(1);
    const answer = uploads();
    await pressSignOut();
    await pass(30_200);
    expect(screen.getByRole("dialog", { name: S3 })).toBeTruthy();
    expect(push).toHaveBeenCalledTimes(3);
    return answer;
  }
  const stay = () => fireEvent.click(within(dialog()!).getByRole("button", { name: "Stay signed in" }));

  it("staying after the landing (B-S7): the notice goes, and no retry's upload or second upload comes", async () => {
    const answer = await failedThenB3();
    await answer(1, OK);
    expect(screen.getByRole("dialog", { name: S7 })).toBeTruthy();
    stay();
    await pass(50);
    expect(screen.queryByText(NOTICE)).toBeNull();
    await pass(16 * 60_000);
    expect(push).toHaveBeenCalledTimes(3);
    expectIn();
  });

  it("landing just after staying: the same", async () => {
    const answer = await failedThenB3();
    stay();
    await pass(50);
    expect(screen.getByText(NOTICE)).toBeTruthy();
    await answer(1, OK);
    expect(screen.queryByText(NOTICE)).toBeNull();
    await pass(16 * 60_000);
    expect(push).toHaveBeenCalledTimes(3);
  });

  it("not landed: the notice stays", async () => {
    await failedThenB3();
    stay();
    await pass(5000);
    expect(screen.getByText(NOTICE)).toBeTruthy();
  });

  it("a change made after staying, then the older copy's upload lands: the notice stays (that copy isn't the latest)", async () => {
    const answer = await failedThenB3();
    stay();
    fireEvent.change(document.getElementById("wish-name")!, { target: { value: "Blue lamp" } });
    fireEvent.change(document.getElementById("wish-price")!, { target: { value: "9" } });
    fireEvent.click(screen.getByRole("button", { name: "+ Add to wishlist" }));
    await pass(50);
    await answer(1, OK);
    expect(screen.getByText(NOTICE)).toBeTruthy();
  });
});
