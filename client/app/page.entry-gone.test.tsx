// TODO 151, PR 2 (owner, 2026-12-09), on the real Home. An entry deleted or purged on another device while its Edit entry
// sheet is open is gone: the sheet closes, as Edit asset's does, so Save can't write what was typed into the deleted copy or
// the purged one, and "Add to Recurring" can't add a payment from a deleted entry. It doesn't open again if the entry comes
// back (restored on the other device). Found in TODO 151's plan: the page found the entry among deleted ones too.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, cleanup } from "@testing-library/react";
import type { LocalFinancials, StoredTransaction } from "../lib/localData";

const SESSION = { userId: "u1", email: "u1@example.invalid", name: "U One" };
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("../lib/auth", () => ({ getSession: () => SESSION, hasValidSession: () => true, signOut: () => {} }));
let account: LocalFinancials;
vi.mock("../lib/localData", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/localData")>();
  return { ...actual, loadData: vi.fn(async () => account), saveData: vi.fn(async (d: LocalFinancials) => { account = d; }) };
});
vi.mock("../lib/syncSeen", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/syncSeen")>()), saveSeen: async () => {}, loadSeen: async () => null }));
vi.mock("../lib/clashNotice", () => ({ takeUnseenClashes: vi.fn(async () => []) }));
let fetchImpl: (local: () => LocalFinancials | null) => Promise<unknown>;
vi.mock("../lib/syncService", () => ({
  fetchAndMerge: (_e: string, l: () => LocalFinancials | null) => fetchImpl(l),
  pullFromServer: vi.fn(async () => ({ ok: false, error: "none" })), pushToServer: async () => ({ ok: true, syncedAt: "2026-12-09T09:00:00.000Z" }), mergeAndPush: vi.fn(),
  recordMergeStored: vi.fn(), buildMergeNoticeText: () => ({ text: "", showReviewLink: false }), NEWER_BACKUP_MESSAGE: "newer", hasAutoPulled: () => true, markAutoPulled: vi.fn(),
  getLastSyncTime: () => "2026-12-05T08:00:00.000Z", checkEmailExists: vi.fn(async () => true), applyBackupChoice: vi.fn(), recordRestoreStored: vi.fn(() => true),
}));

import Home from "./page";
import { DEFAULT_DATA, purgeTransaction } from "../lib/localData";

const ON = { enabled: true, decidedAt: "2026-01-01T12:00:00.000Z" };
const entry = (id: string, date: string): StoredTransaction =>
  ({ id, amount: 15, currency: "USD", bucket: "WANTS", description: "Netflix", date, paymentMethod: "card", createdAt: `${date}T09:00:00.000Z` }) as StoredTransaction;
const E0 = entry("e0", "2026-11-05"), E1 = entry("e1", "2026-12-05");
const fresh = () => { account = { ...DEFAULT_DATA, income: 3000, syncChoice: ON, recurringModelNoticeSeen: true, transactions: [E1, E0] } as LocalFinancials; };
const merged = (f: (l: LocalFinancials) => LocalFinancials) => (local: () => LocalFinancials | null) => {
  const d = f(local()!);
  return Promise.resolve({ ok: true, mergedData: d, serverCopy: d, localChanged: true, serverBehind: false, addedFromServer: 0, conflictDetails: [], clashes: [], nonTransactionDivergence: [], replacedCloses: [], firstSync: false, closedEdits: [] });
};
const unchanged = merged((l) => l);
const onE1 = (f: (t: StoredTransaction) => StoredTransaction) => (l: LocalFinancials) => ({ ...l, transactions: l.transactions.map((t) => (t.id === "e1" ? f(t) : t)) });
const DELETED = "2026-12-09T09:30:00.000Z";

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); vi.setSystemTime(new Date("2026-12-09T10:00:00")); localStorage.clear(); fetchImpl = unchanged; fresh(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const dialog = () => screen.queryByRole("dialog", { name: "Edit entry" });
const e1 = () => account.transactions.find((t) => t.id === "e1")!;
/** Opens Home, then Transactions, then Edit entry on the newest entry (e1), and types a description. */
async function editE1() {
  render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 10000 });
  await pass(500);
  fireEvent.click(screen.getAllByRole("button", { name: /Transactions/ })[0]); await pass(350);
  fireEvent.click(screen.getAllByRole("button", { name: "Edit transaction" })[0]); await pass(50);
  expect(dialog()).not.toBeNull();
  expect((document.getElementById("edit-tx-date") as HTMLInputElement).value).toBe("05"); // e1, not e0
  expect(screen.getByRole("button", { name: "Add to Recurring" })).toBeTruthy(); // logged before in another month
  fireEvent.change(document.getElementById("edit-tx-desc")!, { target: { value: "Changed" } });
}
/** The other device's change arrives: ESSA comes back into view after the once-a-minute limit, and the fetch merges it. */
async function arrives(f: (l: LocalFinancials) => LocalFinancials) {
  fetchImpl = merged(f);
  await pass(61_000);
  fireEvent(window, new Event("focus"));
  fireEvent(document, new Event("visibilitychange"));
  await pass(500);
}

it("deleted on another device while the sheet is open: it closes, and nothing typed is written into the deleted copy", { timeout: 30000 }, async () => {
  await editE1();
  await arrives(onE1((t) => ({ ...t, deletedAt: DELETED })));
  expect(dialog()).toBeNull();
  expect(screen.queryByRole("button", { name: "Add to Recurring" })).toBeNull();
  await pass(5000);
  expect(e1()).toMatchObject({ deletedAt: DELETED, description: "Netflix" });
  expect(account.recurring ?? []).toEqual([]);
});

it("purged on another device while the sheet is open: it closes, and the purged copy stays empty", { timeout: 30000 }, async () => {
  await editE1();
  await arrives(onE1((t) => purgeTransaction({ ...t, deletedAt: DELETED }, new Date("2026-12-09T09:40:00.000Z"))));
  expect(dialog()).toBeNull();
  await pass(5000);
  expect(e1()).toMatchObject({ description: "", amount: 0 });
  expect(e1().purgedAt).toBeTruthy();
});

it("restored on the other device afterwards: the sheet doesn't open again", { timeout: 30000 }, async () => {
  await editE1();
  await arrives(onE1((t) => ({ ...t, deletedAt: DELETED })));
  expect(dialog()).toBeNull();
  await arrives(onE1(({ deletedAt: _gone, ...t }) => t as StoredTransaction));
  expect(e1().deletedAt).toBeUndefined();
  expect(dialog()).toBeNull();
});
