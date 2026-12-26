// The line at the foot of My Finances says "backed up" only when it's true (docs/plans/backup-label-true.md).
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, cleanup } from "@testing-library/react";
import type { LocalFinancials } from "../lib/localData";

const SESSION = { userId: "u1", email: "u1@example.com", name: "U One" };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("../lib/auth", () => ({ getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn() }));
let seed: LocalFinancials;
vi.mock("../lib/localData", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/localData")>();
  return { ...actual, loadData: vi.fn(async () => seed), saveData: vi.fn(async () => {}) };
});
const push = vi.fn();
const fetchMerge = vi.fn();
vi.mock("../lib/syncService", () => ({
  fetchAndMerge: (...a: unknown[]) => fetchMerge(...a),
  pullFromServer: vi.fn(async () => ({ ok: false, error: "none" })),
  pushToServer: (...a: unknown[]) => push(...a),
  mergeAndPush: vi.fn(async () => ({ ok: false })),
  buildMergeNoticeText: () => ({ text: "", showReviewLink: false }),
  hasAutoPulled: () => true, markAutoPulled: vi.fn(), getLastSyncTime: () => "2026-10-05T08:00:00.000Z",
  checkEmailExists: vi.fn(async () => true), applyBackupChoice: vi.fn(),
}));

import Home from "./page";
import { DEFAULT_DATA, cycleStartDayOf } from "../lib/localData";
import { computeDashboard } from "../lib/computeDashboard";
import { currentCycleKey, calendarKeyForDate } from "../lib/period";
import { saveSeen, clearSeen } from "../lib/syncSeen";

const BACKED_UP = "Saved in your browser · backed up to ESSA's server";
const WAITING = "Saved in your browser · not backed up yet";
const STOPPED = "Saved in your browser · backup has stopped on this device";
const UNREACHABLE = { ok: false, unreachable: true, error: "Couldn't reach the server." };

function settled(on = true): LocalFinancials {
  const base = { ...DEFAULT_DATA, income: 3000, syncChoice: { enabled: on, decidedAt: "2026-09-28T12:00:00.000Z" } } as LocalFinancials;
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

/** An upload that lands: the server now holds what it was sent, as the real one records it. */
const lands = async (_email: string, d: LocalFinancials) => { await saveSeen("u1", d); return { ok: true, syncedAt: "2026-10-20T08:00:00.000Z" }; };

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear(); clearSeen("u1"); seed = settled();
  push.mockReset().mockImplementation(lands);
  fetchMerge.mockReset().mockImplementation(async (_e: string, local: () => LocalFinancials) =>
    ({ ok: true, mergedData: local(), localChanged: false, serverBehind: false, addedFromServer: 0, conflictDetails: [], replacedCloses: [], serverCopy: local() }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const go = (name: string) => fireEvent.click(screen.getAllByRole("button", { name })[0]);
const line = () => screen.getByText(/^Saved in your browser/).textContent;
async function open() {
  render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 10000 });
  await pass(200); // the fetch on opening settles: a change made during it is uploaded with it, not 2.5 seconds later
}
function addWish(name: string) {
  go("Wishlist");
  fireEvent.change(document.getElementById("wish-name")!, { target: { value: name } });
  fireEvent.change(document.getElementById("wish-price")!, { target: { value: "22.15" } });
  fireEvent.click(screen.getByRole("button", { name: "+ Add to wishlist" }));
}
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

it("nothing waiting: it says backed up", async () => {
  await open();
  go("My Finances");
  await waitFor(() => expect(line()).toBe(BACKED_UP));
});

it("a change not sent yet: not backed up yet, then backed up once it lands, on the same screen", async () => {
  await open();
  addWish("Amber stool");
  await pass(100);
  go("My Finances");
  await pass(100);
  expect(push).not.toHaveBeenCalled(); // the premise: still inside the 2.5 seconds
  expect(line()).toBe(WAITING);
  await pass(3000);
  expect(push).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(line()).toBe(BACKED_UP));
});

it("the server refuses this device: backup has stopped, never backed up", async () => {
  push.mockReset().mockResolvedValue({ ok: false, credentialsRefused: true, error: "Invalid sync credentials for this account." });
  await open();
  addWish("Amber stool");
  await pass(3000);
  go("My Finances");
  await waitFor(() => expect(line()).toBe(STOPPED));
  addWish("Brass lamp"); // a new entry after it stopped
  await pass(3000);
  go("My Finances");
  await pass(100);
  expect(line()).toBe(STOPPED);
});

it("too large to back up: the same", async () => {
  push.mockReset().mockResolvedValue({ ok: false, tooLarge: true, error: "too large" });
  await open();
  addWish("Amber stool");
  await pass(3000);
  go("My Finances");
  await waitFor(() => expect(line()).toBe(STOPPED));
});

it("an upload that fails: not backed up yet, until a retry lands", async () => {
  push.mockReset().mockResolvedValueOnce(UNREACHABLE).mockImplementation(lands);
  await open();
  addWish("Amber stool");
  await pass(3000);
  go("My Finances");
  await pass(100);
  expect(line()).toBe(WAITING);
  await pass(61_000); // the first retry, a minute after
  expect(push).toHaveBeenCalledTimes(2);
  await waitFor(() => expect(line()).toBe(BACKED_UP));
});

it("a change left unsent before a reload, the server out of reach: not backed up yet", async () => {
  await saveSeen("u1", seed);
  seed = { ...seed, income: 3100, incomeHistory: seed.incomeHistory!.map((h) => ({ ...h, value: 3100 })) };
  fetchMerge.mockReset().mockResolvedValue(UNREACHABLE);
  await open();
  go("My Finances");
  await waitFor(() => expect(line()).toBe(WAITING));
});

it("backup off: only where it's saved", async () => {
  seed = settled(false);
  await open();
  addWish("Amber stool");
  await pass(3000);
  go("My Finances");
  await pass(100);
  expect(line()).toBe("Saved in your browser");
});
