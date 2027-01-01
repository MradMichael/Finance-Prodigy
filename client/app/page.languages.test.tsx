// Home's own notices in French and Arabic: what couldn't be opened, saved or backed up, and what a merge brought
// (docs/plans/arabic.md, part 5). The screens under them have tests of their own.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, waitFor } from "@testing-library/react";
import type { LocalFinancials } from "../lib/localData";

const SESSION = { userId: "u1", email: "1@2", name: "7" };
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
vi.mock("../lib/auth", async (real) => ({ ...(await real<object>()), getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn() }));
const store = vi.hoisted(() => ({ load: async (): Promise<unknown> => null, save: async (): Promise<void> => {} }));
vi.mock("../lib/localData", async (real) => ({ ...(await real<object>()), loadData: () => store.load(), saveData: () => store.save() }));
vi.mock("../lib/clashNotice", () => ({ takeUnseenClashes: async () => [] }));
vi.mock("../lib/syncSeen", async (real) => ({ ...(await real<object>()), saveSeen: async () => {}, loadSeen: async () => null }));
const sync = vi.hoisted(() => ({ fetched: {} as object, pushed: {} as object }));
vi.mock("../lib/syncService", async (real) => ({
  ...(await real<object>()), fetchAndMerge: async () => sync.fetched, pushToServer: async () => sync.pushed, mergeAndPush: async () => ({ ok: false }), pullFromServer: async () => ({ ok: false }),
  hasAutoPulled: () => true, markAutoPulled: vi.fn(), getLastSyncTime: () => "2026-10-05T08:00:00.000Z",
}));

import { checkEachAfter } from "../components/everyWord.fixture";
import { BACKUP_DAMAGED_STOP } from "../lib/damagedBackup";
import { DEFAULT_DATA } from "../lib/localData";
import { LOAD_FAILED } from "../lib/loadFailure";
import { PUSH_NOT_RECORDED_NOTICE } from "../lib/storageNotices";
import { NEWER_BACKUP_MESSAGE, OUTDATED_BUILD_MESSAGE } from "../lib/syncService";
import { RELEASES, storeSeen } from "../lib/whatsNew";
import { said, speak } from "../lib/words";
import Home from "./page";

const DATA = { ...DEFAULT_DATA, userName: "77", income: 2000, recurringModelNoticeSeen: true, syncChoice: { enabled: true, decidedAt: "2026-10-01T09:00:00.000Z" } } as LocalFinancials;
const MERGED = { ok: true, mergedData: DATA, serverCopy: DATA, localChanged: false, serverBehind: false, addedFromServer: 0, conflictDetails: [], replacedCloses: [] };

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
  store.load = async () => DATA; store.save = async () => {};
  sync.fetched = MERGED; sync.pushed = { ok: true };
});
afterEach(() => { speak("en", {}); cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

/** Opens Home in each language once it shows this sentence. What's new is already seen: its past lines stay in English. */
const home = (sentence: string) => checkEachAfter(() => { localStorage.clear(); storeSeen(RELEASES[0].id); return <Home />; }, async () => {
  await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
  await waitFor(() => expect(document.body.textContent).toContain(said(sentence)));
});

it("data that couldn't be opened, and data that's slow to open", { timeout: 60000 }, async () => {
  store.load = async () => { throw new Error("DECRYPT_FAILED"); };
  await home(LOAD_FAILED);
  store.load = () => new Promise(() => {});
  await home("This is taking longer than expected.");
});

it("a save that failed", { timeout: 60000 }, async () => {
  store.save = async () => { throw new DOMException("full", "QuotaExceededError"); };
  sync.fetched = { ...MERGED, localChanged: true };
  await home("Anything that wasn't saved has been undone, so the screen shows only what's stored.");
});

it("a backup that failed, that's too large, that ESSA can't read, or from a newer version", { timeout: 90000 }, async () => {
  sync.fetched = { ...MERGED, serverBehind: true };
  const answers: [object, string][] = [
    [{ ok: false }, "Your latest changes aren't backed up yet. They're safe on this device, and ESSA will try again."],
    [{ ok: false, tooLarge: true }, "Your latest changes can't be backed up: your data is larger than the 2 MB the server can hold. They're safe on this device. Export a copy from Profile to keep one safe."],
    [{ ok: false, unreadable: true }, BACKUP_DAMAGED_STOP], [{ ok: false, newerVersion: true }, NEWER_BACKUP_MESSAGE], [{ ok: false, outdatedBuild: true }, OUTDATED_BUILD_MESSAGE],
    [{ ok: true, notRecorded: true }, PUSH_NOT_RECORDED_NOTICE],
  ];
  for (const [pushed, sentence] of answers) { sync.pushed = pushed; await home(sentence); }
});

it("what a merge brought, with a way to see it", { timeout: 60000 }, async () => {
  const row = (id: string, amount: number) => ({ id, amount, currency: "USD", bucket: "WANTS", description: `*${id}`, date: "2026-10-18" });
  sync.fetched = { ...MERGED, addedFromServer: 3, conflictDetails: ["1", "2", "3"].map((id) => ({ winner: row(id, 5), loser: row(id, 6) })) };
  await home("Review in Transactions");
});
