// Each screen opens at its top (docs/plans/laptop-test-fixes.md, 3), on the real Home. Every screen shares one scrolling
// area, which stayed as far down as the last screen was scrolled. jsdom has no layout, but it keeps scrollTop as set.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, cleanup } from "@testing-library/react";
import type { LocalFinancials } from "../lib/localData";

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
vi.mock("../lib/syncService", () => ({
  fetchAndMerge: vi.fn(async () => ({ ok: true, skipped: true })),
  pullFromServer: vi.fn(async () => ({ ok: false, error: "none" })), pushToServer: async () => ({ ok: true, syncedAt: "2026-12-25T10:00:00.000Z" }), mergeAndPush: vi.fn(),
  recordMergeStored: vi.fn(), buildMergeNoticeText: () => ({ text: "", showReviewLink: false }), NEWER_BACKUP_MESSAGE: "newer", hasAutoPulled: () => true, markAutoPulled: vi.fn(),
  getLastSyncTime: () => "2026-12-25T08:00:00.000Z", checkEmailExists: vi.fn(async () => true), applyBackupChoice: vi.fn(), recordRestoreStored: vi.fn(() => true),
}));

import Home from "./page";
import { DEFAULT_DATA } from "../lib/localData";


beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(2026, 11, 25, 10));
  localStorage.clear();
  account = { ...DEFAULT_DATA, income: 3000, syncChoice: { enabled: false, decidedAt: "2026-01-01T12:00:00.000Z" }, recurringModelNoticeSeen: true } as LocalFinancials;
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const goTo = async (name: string) => { fireEvent.click(screen.getAllByRole("button", { name })[0]); await pass(100); };
const scroller = (inside: HTMLElement) => inside.closest<HTMLElement>('[style*="overflow-y: auto"]')!;

async function open() {
  render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 10000 });
  await pass(500);
  return scroller(screen.getByRole("button", { name: "+ Log cash" }));
}

it("from part-way down Home, Balance Check opens at its top, and so does Home on the way back", { timeout: 20000 }, async () => {
  const area = await open();
  area.scrollTop = 693;
  await goTo("Balance Check");
  expect(area.isConnected).toBe(true);
  expect(area.scrollTop).toBe(0);
  area.scrollTop = 200;
  await goTo("Overview");
  expect(area.scrollTop).toBe(0);
});

it("a change on the screen you're on leaves you where you are", { timeout: 20000 }, async () => {
  const area = await open();
  area.scrollTop = 693;
  await goTo("Overview");
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  await pass(100);
  expect(area.scrollTop).toBe(693);
});

it("Log cash brings its amount into view after the screen starts at the top", { timeout: 20000 }, async () => {
  const area = await open();
  let topWhenShown: number | null = null;
  Element.prototype.scrollIntoView = vi.fn(function (this: Element) { if (this.id === "tx-amount") { topWhenShown = area.scrollTop; area.scrollTop = 120; } });
  area.scrollTop = 693;
  await goTo("+ Log cash");
  expect(topWhenShown).toBe(0);
  expect(area.scrollTop).toBe(120);
});
