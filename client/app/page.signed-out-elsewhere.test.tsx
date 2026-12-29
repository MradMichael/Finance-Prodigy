// docs/plans/other-devices-sign-out.md: the password changed on another device, so the server refuses this one and Home
// signs it out. What a refused device says and doesn't send is in page.sync-refused.test.tsx.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, cleanup } from "@testing-library/react";
import type { LocalFinancials } from "../lib/localData";

const SESSION = { userId: "u1", email: "u1@example.com", name: "U One" };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("../lib/auth", () => ({ getSession: () => SESSION, hasValidSession: () => true, signOut: () => out() }));
const out = vi.fn();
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
import { SYNC_REFUSED_MESSAGE, isSyncRefused, markSyncRefused, markBackupSealedElsewhere } from "../lib/syncRefused";
import { saveData } from "../lib/localData";

const REFUSED = { ok: false, credentialsRefused: true, error: "Invalid sync credentials for this account." };
const FETCH_OK = (_e: string, local: () => LocalFinancials) => ({ ok: true, mergedData: local(), localChanged: false, serverBehind: false, addedFromServer: 0, conflictDetails: [], replacedCloses: [], serverCopy: local() });

function settled(): LocalFinancials {
  const base = { ...DEFAULT_DATA, income: 3000, syncChoice: { enabled: true, decidedAt: "2026-09-28T12:00:00.000Z" } } as LocalFinancials;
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
  localStorage.clear(); sessionStorage.clear(); seed = settled();
  localStorage.setItem("essa_last_sync_u1", "2026-10-05T08:00:00.000Z"); // this device has synced the account
  out.mockReset(); ROUTER.replace.mockReset(); vi.mocked(saveData).mockReset().mockResolvedValue(undefined as never);
  push.mockReset(); fetchMerge.mockReset().mockImplementation(async (e: string, l: () => LocalFinancials) => FETCH_OK(e, l));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

async function open() {
  render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 10000 });
}
async function addWish(name: string) {
  fireEvent.click(screen.getByRole("button", { name: "Wishlist" }));
  fireEvent.change(document.getElementById("wish-name")!, { target: { value: name } });
  fireEvent.change(document.getElementById("wish-price")!, { target: { value: "22.15" } });
  fireEvent.click(screen.getByRole("button", { name: "+ Add to wishlist" }));
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
}
const signedOut = () => ROUTER.replace.mock.calls.some(([to]) => to === "/sign-in");

it("a refused upload signs this device out, once", async () => {
  push.mockResolvedValue(REFUSED);
  await open();
  await addWish("Amber stool");
  await waitFor(() => expect(signedOut()).toBe(true));
  expect(out).toHaveBeenCalledTimes(1);
  expect(push).toHaveBeenCalledTimes(1);
  expect(isSyncRefused("u1")).toBe(true);
  expect(sessionStorage.getItem("essa_signed_out_elsewhere")).toBe("u1@example.com");
});

it("a refused fetch, as ESSA opens, does too", async () => {
  fetchMerge.mockResolvedValue(REFUSED);
  render(<Home />);
  await waitFor(() => expect(signedOut()).toBe(true));
  expect(out).toHaveBeenCalledTimes(1);
  expect(push).not.toHaveBeenCalled();
});

it("what's being saved is stored first", async () => {
  let answer: (r: unknown) => void = () => {};
  push.mockReturnValue(new Promise((r) => { answer = r; }));
  await open();
  await addWish("Amber stool");
  await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
  let stored: () => void = () => {};
  vi.mocked(saveData).mockReturnValue(new Promise<void>((r) => { stored = r; }) as never);
  await addWish("Brass lamp");
  await act(async () => { answer(REFUSED); await vi.advanceTimersByTimeAsync(1000); });
  expect(out).not.toHaveBeenCalled();
  await act(async () => { stored(); await vi.advanceTimersByTimeAsync(1000); });
  expect(out).toHaveBeenCalledTimes(1);
});

it("signed in again with the old password: it stays open, says backup has stopped, and asks the server nothing", async () => {
  markSyncRefused("u1");
  await open();
  await addWish("Amber stool");
  expect(screen.getByText(SYNC_REFUSED_MESSAGE)).toBeTruthy();
  expect(out).not.toHaveBeenCalled();
  expect(push).not.toHaveBeenCalled();
  expect(fetchMerge).not.toHaveBeenCalled();
});

it("a device that never synced the account, or one stopped only for an encrypted copy, stays signed in", async () => {
  push.mockResolvedValue(REFUSED);
  localStorage.removeItem("essa_last_sync_u1");
  await open();
  await addWish("Amber stool");
  expect(await screen.findByText(SYNC_REFUSED_MESSAGE)).toBeTruthy();
  expect(out).not.toHaveBeenCalled();
  cleanup();
  localStorage.clear();
  localStorage.setItem("essa_last_sync_u1", "2026-10-05T08:00:00.000Z");
  push.mockClear().mockImplementation(async () => { markBackupSealedElsewhere("u1"); return REFUSED; });
  await open();
  await addWish("Amber stool");
  await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
  expect(out).not.toHaveBeenCalled();
});
