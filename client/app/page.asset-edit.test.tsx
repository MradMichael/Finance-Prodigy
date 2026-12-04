// TODO 145 (owner-decided 2026-12-01: E1 (a)), on the real Home. My Finances → Manage → Other Assets → "Edit Car" opens Edit
// asset. A saved value counts in this month's net worth; past months keep theirs, as each month's is stored once and never
// worked out again (the plan's runs, `todo145/asset-run`). Around the month's end the month the edit was made in takes it,
// by the device's own clock (local times here, so each CI zone runs its own month end). Removed on another device while the
// sheet is open: it closes, and nothing is written back.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, cleanup } from "@testing-library/react";
import type { LocalFinancials, StoredAsset } from "../lib/localData";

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
  pullFromServer: vi.fn(async () => ({ ok: false, error: "none" })), pushToServer: async () => ({ ok: true, syncedAt: "2026-10-07T19:00:00.000Z" }), mergeAndPush: vi.fn(),
  recordMergeStored: vi.fn(), buildMergeNoticeText: () => ({ text: "", showReviewLink: false }), NEWER_BACKUP_MESSAGE: "newer", hasAutoPulled: () => true, markAutoPulled: vi.fn(),
  getLastSyncTime: () => "2026-10-05T08:00:00.000Z", checkEmailExists: vi.fn(async () => true), applyBackupChoice: vi.fn(), recordRestoreStored: vi.fn(() => true),
}));

import Home from "./page";
import { DEFAULT_DATA, recordDeletion } from "../lib/localData";

const OFF = { enabled: false, decidedAt: "2026-01-01T12:00:00.000Z" };
const CAR: StoredAsset = { id: "a1", name: "Car", value: 10000, currency: "USD", createdAt: "2026-09-15T09:00:00.000Z" };
const fresh = (o: Partial<LocalFinancials> = {}) => { account = { ...DEFAULT_DATA, income: 3000, syncChoice: OFF, recurringModelNoticeSeen: true, emergencyFundBalance: 5000, emergencyFundOpeningBalance: 5000, assets: [CAR], ...o } as LocalFinancials; };
const unchanged = (local: () => LocalFinancials | null) => Promise.resolve({ ok: true, mergedData: local(), serverCopy: local(), localChanged: false, serverBehind: false, addedFromServer: 0, conflictDetails: [], clashes: [], nonTransactionDivergence: [], replacedCloses: [], firstSync: false, closedEdits: [] });

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); localStorage.clear(); fetchImpl = unchanged; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** Opens Home at a local time, lets the month's snapshot be written, and leaves it open. */
async function open(at: string) {
  vi.setSystemTime(new Date(at));
  render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 10000 });
  await pass(500);
}
/** Opens Home at a local time and closes it again (a visit). */
async function visit(at: string) { await open(at); cleanup(); }
async function editCar() {
  fireEvent.click(screen.getAllByRole("button", { name: "My Finances" })[0]); await pass(350);
  fireEvent.click(screen.getAllByRole("button", { name: /Manage/ })[0]); await pass(80);
  fireEvent.click(screen.getAllByRole("button", { name: /Other Assets/ }).at(-1)!); await pass(80);
  fireEvent.click(screen.getByRole("button", { name: "Edit Car" })); await pass(50);
}
async function saveValue(v: string) {
  fireEvent.change(document.getElementById("edit-asset-value")!, { target: { value: v } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await pass(500);
}
const months = () => (account.netWorthHistory ?? []).map((e) => `${e.ym} ${e.value}`).join(" | ");

it("Edit Car opens Edit asset; Save stores the value, stamped", async () => {
  fresh();
  await open("2026-12-04T10:00:00");
  await editCar();
  expect(screen.getByRole("dialog", { name: "Edit asset" })).toBeTruthy();
  await saveValue("8500");
  expect(screen.queryByRole("dialog", { name: "Edit asset" })).toBeNull();
  expect(account.assets).toEqual([{ ...CAR, value: 8500, updatedAt: account.assets[0].updatedAt }]);
  expect(account.assets[0].updatedAt).toBeTruthy();
});

it("past months keep theirs; this month's is the new total", async () => {
  fresh();
  await visit("2026-09-20T10:00:00"); await visit("2026-10-20T10:00:00"); await visit("2026-11-20T10:00:00");
  await open("2026-12-01T10:00:00");
  const past = (account.netWorthHistory ?? []).filter((e) => e.ym < "2026-12");
  expect(months()).toBe("2026-09 15000 | 2026-10 15000 | 2026-11 15000 | 2026-12 15000");
  await editCar();
  await saveValue("8500");
  expect(months()).toBe("2026-09 15000 | 2026-10 15000 | 2026-11 15000 | 2026-12 13500");
  expect((account.netWorthHistory ?? []).filter((e) => e.ym < "2026-12")).toEqual(past);
});

it("edited at 23:50 on 30 November: November takes it", async () => {
  fresh();
  await visit("2026-09-20T10:00:00"); await visit("2026-10-20T10:00:00");
  await open("2026-11-30T23:50:00");
  await editCar();
  await saveValue("8500");
  cleanup();
  await visit("2026-12-01T00:10:00");
  expect(months()).toBe("2026-09 15000 | 2026-10 15000 | 2026-11 13500 | 2026-12 13500");
});

it("edited at 00:10 on 1 December: November keeps its own", async () => {
  fresh();
  await visit("2026-09-20T10:00:00"); await visit("2026-10-20T10:00:00"); await visit("2026-11-30T23:50:00");
  await open("2026-12-01T00:10:00");
  await editCar();
  await saveValue("8500");
  expect(months()).toBe("2026-09 15000 | 2026-10 15000 | 2026-11 15000 | 2026-12 13500");
});

it("removed on another device while the sheet is open: it closes, and nothing is written back", async () => {
  fresh({ syncChoice: { enabled: true, decidedAt: "2026-01-01T12:00:00.000Z" } });
  await open("2026-12-04T10:00:00");
  await editCar();
  fireEvent.change(document.getElementById("edit-asset-value")!, { target: { value: "8500" } });
  fetchImpl = (local) => {
    const l = local()!;
    const gone = { ...l, assets: [], deletedKeys: recordDeletion(l, "assets", "a1") } as LocalFinancials;
    return Promise.resolve({ ok: true, mergedData: gone, serverCopy: gone, localChanged: true, serverBehind: false, addedFromServer: 0, conflictDetails: [], clashes: [], nonTransactionDivergence: [], replacedCloses: [], firstSync: false, closedEdits: [] });
  };
  await pass(61_000);
  fireEvent(window, new Event("focus"));
  fireEvent(document, new Event("visibilitychange"));
  await pass(500);
  expect(screen.queryByRole("dialog", { name: "Edit asset" })).toBeNull();
  expect(account.assets).toEqual([]);
  await pass(5000);
  expect(account.assets).toEqual([]);
});
