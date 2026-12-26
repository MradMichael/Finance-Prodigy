// App plan item 7: in the phone app, the two sync stops (the build floor and a backup from a newer version) open
// the "Update ESSA" screen and use the store's wording on Home; on the website they keep the website's sentence.
// The harness is page.upload-floor.test.tsx's.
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
import { APP_UPDATE, storeUrl } from "../lib/appUpdate";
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

const savedTarget = process.env.NEXT_PUBLIC_ESSA_TARGET;
beforeEach(() => { process.env.NEXT_PUBLIC_ESSA_TARGET = "app"; vi.useFakeTimers({ shouldAdvanceTime: true }); seed = settled(); push.mockReset(); merge.mockReset().mockResolvedValue({ ok: false }); });
afterEach(() => { vi.useRealTimers(); if (savedTarget === undefined) delete process.env.NEXT_PUBLIC_ESSA_TARGET; else process.env.NEXT_PUBLIC_ESSA_TARGET = savedTarget; });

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

it("in the app, the build floor opens the update screen with a link to Google Play", async () => {
  push.mockResolvedValue({ ok: false, outdatedBuild: true });
  await editAndUpload();
  const dialog = await screen.findByRole("dialog", { name: "Update ESSA" });
  expect(dialog.textContent).toContain(APP_UPDATE.outdated);
  expect(screen.getByRole("link", { name: "Open Google Play" }).getAttribute("href")).toBe(storeUrl());
  expect(screen.queryByText(S2)).toBeNull(); // "Reload ESSA" can't update an app
});

it("in the app, a backup from a newer version does the same, and Not now leaves the notice on Home", async () => {
  push.mockResolvedValue({ ok: false, newerVersion: true });
  await editAndUpload();
  await screen.findByRole("dialog", { name: "Update ESSA" });
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  expect(screen.queryByRole("dialog", { name: "Update ESSA" })).toBeNull();
  expect(screen.getByText(APP_UPDATE.newer)).toBeTruthy(); // the notice (an alert behind a closed dialog stays assertive: behindDialog.ts)
  expect(screen.queryByText(S1)).toBeNull();
});

it("in ESSA Test, the screen opens the test files' page, and Home says when a newer file is ready", async () => {
  vi.stubEnv("NEXT_PUBLIC_ESSA_TEST_BUILD", "57");
  const file = "https://github.com/MradMichael/Finance-Prodigy/releases/download/phone-test-58/essa-test-58.apk";
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify([{ tag_name: "phone-test-58", draft: false, assets: [{ name: "essa-test-58.apk", browser_download_url: file }] }]), { status: 200 })));
  try {
    push.mockResolvedValue({ ok: false, outdatedBuild: true });
    await editAndUpload();
    expect(screen.getByRole("link", { name: "Download it", hidden: true }).getAttribute("href")).toBe(file);
    await screen.findByRole("dialog", { name: "Update ESSA" });
    expect(screen.getByRole("link", { name: "Open the download page" }).getAttribute("href")).toBe("https://github.com/MradMichael/Finance-Prodigy/releases");
    expect(screen.queryByRole("link", { name: "Open Google Play" })).toBeNull();
  } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});
