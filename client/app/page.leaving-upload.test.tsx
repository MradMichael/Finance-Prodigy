// TODO 137 (owner, 2026-12-09, A and D2), Home's half: what's owed is uploaded at once when the page goes away.
// "Owed" is an edit's upload still waiting its 2.5 s, or a failed upload waiting for its retry. When the page becomes
// hidden (or `pagehide`), that upload goes now, through every gate the automatic upload has, with the copy last stored
// on this device and the leaving option (no recovery token; it only updates a backup that exists). If the page stays,
// its answer is handled as any upload's, and "no copy on the server" is followed at once by the ordinary upload, which
// creates the backup with the recovery code. The harness is page.sign-out.test.tsx's.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, cleanup } from "@testing-library/react";
import type { LocalFinancials } from "../lib/localData";

const SESSION = { userId: "u1", email: "u1@example.com", name: "U One" };
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
const signOut = vi.fn();
vi.mock("../lib/auth", () => ({ getSession: () => SESSION, hasValidSession: () => true, signOut: () => signOut() }));
let seed: LocalFinancials;
const saved: LocalFinancials[] = [];
let storeGate: Promise<void> | null = null; // while set, a save waits for it
vi.mock("../lib/localData", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/localData")>();
  return {
    ...actual,
    loadData: vi.fn(async () => seed),
    saveData: vi.fn(async (d: LocalFinancials) => { if (storeGate) await storeGate; saved.push(d); }),
  };
});
vi.mock("../lib/syncSeen", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/syncSeen")>();
  return { ...actual, saveSeen: vi.fn(async () => {}), loadSeen: vi.fn(async () => actual.seenOf(saved.at(-1) ?? seed)) };
});
vi.mock("../lib/clashNotice", () => ({ takeUnseenClashes: vi.fn(async () => []) }));
const push = vi.fn();
vi.mock("../lib/syncService", () => ({
  fetchAndMerge: vi.fn(async (_e: string, local: () => LocalFinancials | null) => ({ ok: true, mergedData: local(), serverCopy: local(), localChanged: false, serverBehind: false, addedFromServer: 0, conflictDetails: [], clashes: [], nonTransactionDivergence: [], replacedCloses: [], firstSync: false, closedEdits: [] })),
  pullFromServer: vi.fn(async () => ({ ok: false, error: "none" })),
  pushToServer: (...a: unknown[]) => push(...a),
  mergeAndPush: vi.fn(async () => ({ ok: false })),
  recordMergeStored: vi.fn(async () => {}),
  buildMergeNoticeText: () => ({ text: "", showReviewLink: false }),
  NEWER_BACKUP_MESSAGE: "newer", hasAutoPulled: () => true, markAutoPulled: vi.fn(), getLastSyncTime: () => "2026-10-05T08:00:00.000Z",
  checkEmailExists: vi.fn(async () => true), applyBackupChoice: vi.fn(), recordRestoreStored: vi.fn(() => true),
}));

import Home from "./page";
import { DEFAULT_DATA, cycleStartDayOf } from "../lib/localData";
import { computeDashboard } from "../lib/computeDashboard";
import { currentCycleKey, calendarKeyForDate } from "../lib/period";

const NOTICE = /Your latest changes aren.t backed up yet/;
const ON = { enabled: true, decidedAt: "2026-09-28T12:00:00.000Z" };
const OK = { ok: true, syncedAt: "2026-12-09T20:00:00.000Z" };
const FAIL = { ok: false, error: "The server had a problem (error 503). Try again in a minute." };

/** Data whose monthly snapshots are already current, so opening writes nothing. */
function settled(extra: Partial<LocalFinancials> = {}): LocalFinancials {
  const base = { ...DEFAULT_DATA, income: 3000, syncChoice: ON, ...extra } as LocalFinancials;
  const dash = computeDashboard(base);
  const now = new Date();
  const cycle = currentCycleKey(now, cycleStartDayOf(base));
  return {
    ...base,
    netWorthHistory: [{ ym: calendarKeyForDate(now), value: dash.netWorth.total, leftOut: dash.notCounted.netWorthEntries }],
    incomeHistory: [{ ym: cycle, value: base.income }],
    lbpRateHistory: [{ ym: cycle, value: base.lbpRate }],
    budgetRuleHistory: [{ ym: cycle, ...dash.budgetTargetPct }],
  } as LocalFinancials;
}

function visibility(v: "hidden" | "visible") {
  Object.defineProperty(document, "visibilityState", { value: v, configurable: true });
  Object.defineProperty(document, "hidden", { value: v === "hidden", configurable: true });
}
const hide = () => act(async () => { visibility("hidden"); document.dispatchEvent(new Event("visibilitychange")); });
const show = () => act(async () => { visibility("visible"); document.dispatchEvent(new Event("visibilitychange")); });
const pageHide = () => act(async () => { window.dispatchEvent(new Event("pagehide")); });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  seed = settled();
  saved.length = 0;
  storeGate = null;
  push.mockReset(); signOut.mockReset(); ROUTER.push.mockReset();
  push.mockResolvedValue(OK);
  visibility("visible");
});
afterEach(async () => { cleanup(); await show(); vi.useRealTimers(); vi.restoreAllMocks(); });

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function open() {
  const r = render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 10000 });
  await pass(50);
  return r;
}
function edit(name = "Amber stool", price = "22.15") {
  fireEvent.click(screen.getByRole("button", { name: "Wishlist" }));
  fireEvent.change(document.getElementById("wish-name")!, { target: { value: name } });
  fireEvent.change(document.getElementById("wish-price")!, { target: { value: price } });
  fireEvent.click(screen.getByRole("button", { name: "+ Add to wishlist" }));
}
const wishes = (d: LocalFinancials) => (d.wishlist ?? []).map((w) => w.name);
const optsOf = (n: number) => push.mock.calls[n][2] as { leaving?: boolean } | undefined;
const leavingCalls = () => push.mock.calls.filter((c) => (c[2] as { leaving?: boolean } | undefined)?.leaving === true);
/** Uploads that answer when told to. */
function uploads() {
  const answer: ((r: unknown) => void)[] = [];
  push.mockImplementation(() => new Promise((r) => { answer.push(r); }));
  return async (n: number, r: unknown) => { await act(async () => { answer[n](r); await vi.advanceTimersByTimeAsync(30); }); };
}

describe("A: an edit's upload, owed, goes as the page goes away", () => {
  it("hidden within the 2.5 s: one upload at once, of the copy stored, with the leaving option; none when the 2.5 s pass", async () => {
    await open();
    edit();
    await pass(100);
    expect(push).not.toHaveBeenCalled();
    await hide();
    expect(push).toHaveBeenCalledTimes(1);
    const [email, copy] = push.mock.calls[0] as [string, LocalFinancials];
    expect(email).toBe(SESSION.email);
    expect(copy).toBe(saved.at(-1));
    expect(wishes(copy)).toEqual(["Amber stool"]);
    expect(optsOf(0)).toEqual({ leaving: true });
    await pass(3000);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("hidden with nothing owed: no upload", async () => {
    await open();
    await hide();
    await pass(3000);
    expect(push).not.toHaveBeenCalled();
  });

  it("hidden while a newer change is still being stored: the copy sent is the last one stored", async () => {
    await open();
    edit("Amber stool");
    await pass(100);
    let release!: () => void;
    storeGate = new Promise<void>((r) => { release = r; });
    edit("Brass lamp", "40");
    await pass(50);
    await hide();
    expect(push).toHaveBeenCalledTimes(1);
    expect(wishes(push.mock.calls[0][1] as LocalFinancials)).toEqual(["Amber stool"]);
    await act(async () => { release(); });
  });

  it("hidden, then pagehide: one upload, not two", async () => {
    await open();
    edit();
    await pass(100);
    await hide();
    await pageHide();
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("pagehide alone (a browser that skips the first): the upload goes", async () => {
    await open();
    edit();
    await pass(100);
    await pageHide();
    expect(leavingCalls()).toHaveLength(1);
  });

  it("an edit, then Profile within the 2.5 s (Home closed), then hidden: the upload still goes", async () => {
    const { unmount } = await open();
    edit();
    await pass(100);
    unmount();
    await hide();
    expect(leavingCalls()).toHaveLength(1);
    expect(wishes(leavingCalls()[0][1] as LocalFinancials)).toEqual(["Amber stool"]);
  });

  it("the page comes back before the answer: \"Synced\", as after any upload", async () => {
    const answer = uploads();
    await open();
    edit();
    await pass(100);
    await hide();
    await show();
    await answer(0, OK);
    expect((await screen.findAllByText("Synced")).length).toBeGreaterThan(0);
  });
});

describe("A: a failed upload waiting for its retry", () => {
  it("goes now when hidden; a failure keeps the notice and the remaining retries", async () => {
    push.mockResolvedValue(FAIL);
    await open();
    edit();
    await pass(3000);
    expect(push).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(NOTICE)).toBeTruthy();
    await hide();
    expect(push).toHaveBeenCalledTimes(2);
    expect(optsOf(1)).toEqual({ leaving: true });
    expect(wishes(push.mock.calls[1][1] as LocalFinancials)).toEqual(["Amber stool"]);
    await show();
    await pass(100);
    expect(screen.getByText(NOTICE)).toBeTruthy();
    await pass(60_000);
    expect(push).toHaveBeenCalledTimes(3); // the 1-minute retry, as before
    expect(optsOf(2)?.leaving).not.toBe(true);
  });
});

describe("A: nothing goes where the automatic upload wouldn't", () => {
  it("backup off: nothing on hiding", async () => {
    seed = settled({ syncChoice: { enabled: false, decidedAt: "2026-09-28T12:00:00.000Z" } });
    await open();
    edit();
    await pass(100);
    await hide();
    await pass(3000);
    expect(push).not.toHaveBeenCalled();
  });

  it("stopped for a newer backup: nothing on hiding", async () => {
    push.mockResolvedValueOnce({ ok: false, newerVersion: true });
    await open();
    edit();
    await pass(3000);
    expect(push).toHaveBeenCalledTimes(1);
    edit("Brass lamp", "40");
    await pass(100);
    await hide();
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("stopped for a refused password: nothing on hiding", async () => {
    push.mockResolvedValueOnce({ ok: false, credentialsRefused: true, error: "Invalid sync credentials for this account." });
    await open();
    edit();
    await pass(3000);
    expect(push).toHaveBeenCalledTimes(1);
    edit("Brass lamp", "40");
    await pass(100);
    await hide();
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("a sign-out in progress uploads first itself: nothing more on hiding", async () => {
    uploads();
    await open();
    edit();
    await pass(100);
    fireEvent.click(screen.getByRole("button", { name: /account menu/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Sign out/ }));
    await pass(60);
    expect(push).toHaveBeenCalledTimes(1); // the sign-out's own upload, waiting for its answer
    await hide();
    expect(push).toHaveBeenCalledTimes(1);
    expect(leavingCalls()).toHaveLength(0);
  });

  it("a failed upload waiting for its retry, then a sign-out uploading it: nothing more on hiding", async () => {
    push.mockResolvedValueOnce(FAIL);
    await open();
    edit();
    await pass(3000);
    expect(push).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(NOTICE)).toBeTruthy();
    uploads();
    fireEvent.click(screen.getByRole("button", { name: /account menu/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Sign out/ }));
    await pass(60);
    expect(push).toHaveBeenCalledTimes(2); // the sign-out's own upload, waiting for its answer
    await hide();
    expect(push).toHaveBeenCalledTimes(2);
    expect(leavingCalls()).toHaveLength(0);
  });
});

describe("D2: no copy on the server", () => {
  it("the leaving upload creates nothing; the page still here, the ordinary upload follows at once and creates it", async () => {
    push.mockResolvedValueOnce({ ok: false, noCopy: true });
    await open();
    edit();
    await pass(100);
    await hide();
    await pass(50);
    expect(push).toHaveBeenCalledTimes(2);
    expect(optsOf(0)).toEqual({ leaving: true });
    expect(optsOf(1)).toBeUndefined();
    expect(push.mock.calls[1][1]).toBe(push.mock.calls[0][1]);
  });
});
