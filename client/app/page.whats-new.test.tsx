// What's new (plan docs/plans/whats-new.md): Home shows the card once the account's data is loaded. The harness is
// page.app-update.test.tsx's.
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
import { RELEASES, SEEN_KEY, WHATS_NEW } from "../lib/whatsNew";
import { DEFAULT_DATA, cycleStartDayOf } from "../lib/localData";
import { computeDashboard } from "../lib/computeDashboard";
import { currentCycleKey, calendarKeyForDate } from "../lib/period";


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

beforeEach(() => { localStorage.clear(); seed = settled(); push.mockReset(); merge.mockReset().mockResolvedValue({ ok: false }); });

it("Home shows What's new once for an account with entries, and Got it closes it", async () => {
  seed = settled(); // a salary in Setup: not a new account
  render(<Home />);
  const card = await screen.findByRole("dialog", { name: WHATS_NEW.title }, { timeout: 10000 });
  expect(card.textContent).toContain(RELEASES[0].lines[0]);
  fireEvent.click(screen.getByRole("button", { name: WHATS_NEW.ok }));
  expect(screen.queryByRole("dialog", { name: WHATS_NEW.title })).toBeNull();
  expect(localStorage.getItem(SEEN_KEY)).toBe(RELEASES[0].id);
});

it("a new account's Home shows no What's new", async () => {
  seed = { ...DEFAULT_DATA } as LocalFinancials;
  render(<Home />);
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  await waitFor(() => expect(localStorage.getItem(SEEN_KEY)).toBe(RELEASES[0].id));
  expect(screen.queryByRole("dialog", { name: WHATS_NEW.title })).toBeNull();
});
