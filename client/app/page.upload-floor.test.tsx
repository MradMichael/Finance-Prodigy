// TODO 154 (owner, 2026-12-07): an upload refused because this app is older than the backup (the schema floor) or than
// the server's minimum build (the build floor). The page stops syncing, says which in the owner's words, and doesn't
// retry (a retry can't succeed until a reload). Its changes stay on the device. The harness is
// page.backup-too-large.test.tsx's.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import type { LocalFinancials } from "../lib/localData";

const { S1, S2 } = vi.hoisted(() => ({
  S1: "Your backup was saved by a newer version of ESSA, so this device has stopped syncing. Reload ESSA to update it. Until then, changes stay on this device.",
  S2: "This version of ESSA is out of date, so this device has stopped syncing. Reload ESSA to update it. Until then, changes stay on this device.",
}));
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
const merge = vi.fn();
vi.mock("../lib/syncService", () => ({
  fetchAndMerge: vi.fn(async (_e: string, local: () => LocalFinancials) => ({ ok: true, mergedData: local(), localChanged: false, serverBehind: false, addedFromServer: 0, conflictDetails: [], clashes: [], nonTransactionDivergence: [], replacedCloses: [], closedEdits: [] })),
  pullFromServer: vi.fn(async () => ({ ok: false, error: "none" })),
  pushToServer: (...a: unknown[]) => push(...a),
  mergeAndPush: (...a: unknown[]) => merge(...a),
  buildMergeNoticeText: () => ({ text: "", showReviewLink: false }),
  hasAutoPulled: () => true, markAutoPulled: vi.fn(), getLastSyncTime: () => "2026-10-05T08:00:00.000Z",
  checkEmailExists: vi.fn(async () => true), applyBackupChoice: vi.fn(),
  NEWER_BACKUP_MESSAGE: S1, OUTDATED_BUILD_MESSAGE: S2,
}));

import Home from "./page";
import { DEFAULT_DATA, cycleStartDayOf } from "../lib/localData";
import { computeDashboard } from "../lib/computeDashboard";
import { currentCycleKey, calendarKeyForDate } from "../lib/period";

const RETRY_NOTICE = "Your latest changes aren't backed up yet. They're safe on this device, and ESSA will try again.";

function settled(): LocalFinancials {
  const base = { ...DEFAULT_DATA, income: 3000, syncChoice: { enabled: true, decidedAt: "2026-09-28T12:00:00.000Z" } } as LocalFinancials;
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

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); seed = settled(); push.mockReset(); merge.mockReset().mockResolvedValue({ ok: false }); });
afterEach(() => { vi.useRealTimers(); });

async function editAndUpload() {
  render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 10000 });
  fireEvent.click(screen.getByRole("button", { name: "Wishlist" }));
  fireEvent.change(document.getElementById("wish-name")!, { target: { value: "Amber stool" } });
  fireEvent.change(document.getElementById("wish-price")!, { target: { value: "22.15" } });
  fireEvent.click(screen.getByRole("button", { name: "+ Add to wishlist" }));
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
}

it("the build floor: S2, no retry, nothing more sent in 20 minutes", async () => {
  push.mockResolvedValue({ ok: false, outdatedBuild: true });
  await editAndUpload();
  expect(await screen.findByText(S2)).toBeTruthy();
  expect(screen.queryByText(RETRY_NOTICE)).toBeNull();
  await act(async () => { await vi.advanceTimersByTimeAsync(20 * 60_000); });
  expect(push).toHaveBeenCalledTimes(1);
});

it("the schema floor: S1, as for a backup from newer code (the control)", async () => {
  push.mockResolvedValue({ ok: false, newerVersion: true });
  await editAndUpload();
  expect(await screen.findByText(S1)).toBeTruthy();
  expect(screen.queryByText(S2)).toBeNull();
});

it("a conflict whose merged push meets the build floor: S2, no retry", async () => {
  push.mockResolvedValue({ ok: false, conflict: true, error: "Server data has changed since your last sync." });
  merge.mockResolvedValue({ ok: false, outdatedBuild: true });
  await editAndUpload();
  expect(await screen.findByText(S2)).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(20 * 60_000); });
  expect(push).toHaveBeenCalledTimes(1);
});
