// U3 (owner, session 33): the failed-backup notice's Dismiss. The harness is page.backup-retry.test.tsx's.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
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
vi.mock("../lib/syncService", () => ({
  fetchAndMerge: vi.fn(async (_e: string, local: () => LocalFinancials) => ({ ok: true, mergedData: local(), localChanged: false, serverBehind: false, addedFromServer: 0, conflictDetails: [], replacedCloses: [] })),
  pullFromServer: vi.fn(async () => ({ ok: false, error: "none" })),
  pushToServer: (...a: unknown[]) => push(...a),
  mergeAndPush: vi.fn(async () => ({ ok: false })),
  buildMergeNoticeText: () => ({ text: "", showReviewLink: false }),
  hasAutoPulled: () => true, markAutoPulled: vi.fn(), getLastSyncTime: () => "2026-10-05T08:00:00.000Z",
  checkEmailExists: vi.fn(async () => true), applyBackupChoice: vi.fn(),
}));

import Home from "./page";
import { DEFAULT_DATA, cycleStartDayOf, saveData } from "../lib/localData";
import { computeDashboard } from "../lib/computeDashboard";
import { currentCycleKey, calendarKeyForDate } from "../lib/period";

const NOTICE = "Your latest changes aren't backed up yet. They're safe on this device, and ESSA will try again.";
const FAIL = { ok: false, error: "Sync failed (HTTP 503)." };
const OK = { ok: true, syncedAt: "2026-10-07T19:00:00.000Z" };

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
  seed = settled();
  push.mockReset();
});
afterEach(() => { vi.useRealTimers(); });

const minutes = (n: number) => act(async () => { await vi.advanceTimersByTimeAsync(n * 60_000); });

/** Open, make one edit, and let its upload run. */
async function editAndUpload() {
  render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 10000 });
  fireEvent.click(screen.getByRole("button", { name: "Wishlist" }));
  fireEvent.change(document.getElementById("wish-name")!, { target: { value: "Amber stool" } });
  fireEvent.change(document.getElementById("wish-price")!, { target: { value: "22.15" } });
  fireEvent.click(screen.getByRole("button", { name: "+ Add to wishlist" }));
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); }); // the 2.5 s debounce
  await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
}

// U3 (owner, session 33, DECISIONS_PENDING 17 (a); the existing "Dismiss" label): the failed-backup
// notice can be dismissed. It stays away until a backup succeeds; the next failure shows it again.
describe("U3: dismissing the failed-backup notice", () => {
  it("Dismiss hides it while the backup is still failing", async () => {
    push.mockResolvedValue(FAIL);
    await editAndUpload();
    await screen.findByText(NOTICE);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(NOTICE)).toBeNull();
    await minutes(1); // a failing retry doesn't bring it back
    await waitFor(() => expect(push).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it("after a backup succeeds, the next failure shows it again", async () => {
    push.mockResolvedValueOnce(FAIL).mockResolvedValueOnce(OK).mockResolvedValue(FAIL);
    await editAndUpload();
    await screen.findByText(NOTICE);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    await minutes(1); // the scheduled retry succeeds
    await waitFor(() => expect(push).toHaveBeenCalledTimes(2));
    // A new edit, whose upload fails.
    fireEvent.change(document.getElementById("wish-name")!, { target: { value: "Teal lamp" } });
    fireEvent.change(document.getElementById("wish-price")!, { target: { value: "31" } });
    fireEvent.click(screen.getByRole("button", { name: "+ Add to wishlist" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    await waitFor(() => expect(push).toHaveBeenCalledTimes(3));
    expect(await screen.findByText(NOTICE)).toBeTruthy();
  });
});

// Session 52 (owner, R8): on a phone the notice floated over the top of every screen (it covered the stats strip
// and the title) until dismissed. Below md it is now in the page's flow, under the top bar, and pushes the screen
// down like the offline strip; from md up it stays fixed at the top right. jsdom does no layout: the classes and
// the order in the page are checked here, the screen itself live.
describe("R8: the failed-backup notice sits in the page flow on a phone", () => {
  it("fixed only from md up, and before the screen's content in the page", async () => {
    push.mockResolvedValue(FAIL);
    await editAndUpload();
    const notice = screen.getByText(NOTICE).parentElement!;
    const classes = notice.className.split(/\s+/);
    // Session 55 (owner): from md the notices' region is the fixed box (a column, so notices stack); a notice isn't.
    const region = notice.closest('[role="status"]')!.className.split(/\s+/);
    expect(region).toEqual(expect.arrayContaining(["md:fixed", "md:flex", "md:flex-col", "md:right-4", "md:max-w-md"]));
    expect(classes).not.toContain("md:fixed");
    expect(classes).not.toContain("fixed");
    const content = document.getElementById("wish-name")!;
    expect(notice.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Still one live region that's always on the page (A11Y-03).
    expect(notice.closest('[role="status"]')).not.toBeNull();
    // From md up, with no save error above it, it sits at the top.
    expect(region).toContain("md:top-4");
  });

  // Session 53 (owner): with a save error showing too, the phone kept the old floating stack (the save error
  // fixed under the top bar, the backup notice fixed under it), over the screen. Now both are in the page's flow
  // on a phone, the save error first; from md up both stay fixed at the top right, stacked as before.
  it("stays in the flow when a save error shows too, under the save error, which is in the flow as well", async () => {
    push.mockResolvedValue(FAIL);
    await editAndUpload();
    await screen.findByText(NOTICE);
    vi.mocked(saveData).mockRejectedValueOnce(new DOMException("The quota has been exceeded.", "QuotaExceededError"));
    fireEvent.change(document.getElementById("wish-name")!, { target: { value: "Teal lamp" } });
    fireEvent.change(document.getElementById("wish-price")!, { target: { value: "31" } });
    fireEvent.click(screen.getByRole("button", { name: "+ Add to wishlist" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Couldn't save on this device.");
    const notice = screen.getByText(NOTICE).parentElement!;
    const region = notice.closest('[role="status"]')!;
    for (const el of [alert, notice, region]) {
      const classes = el.className.split(/\s+/);
      expect(classes).not.toContain("fixed");
      expect(classes.includes("md:fixed")).toBe(el !== notice);
      expect(classes.filter((c) => /^top-/.test(c))).toEqual([]); // no phone offset: the flow places it
    }
    // The order in the page is the order on a phone: the save error, the backup notice, then the screen.
    expect(alert.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(notice.compareDocumentPosition(document.getElementById("wish-name")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // From md up: the save error at the top, the backup notice stacked under it.
    expect(alert.className.split(/\s+/)).toContain("md:top-4");
    expect(region.className.split(/\s+/)).toContain("md:top-[7.5rem]");
    expect(region.className.split(/\s+/)).not.toContain("md:top-4");
  });
});
