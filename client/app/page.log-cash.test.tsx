// "+ Log cash" on the real Home (docs/plans/laptop-test-fixes.md, 1). My Finances isn't on the page when Home's button
// or the shortcut asks, so its form opens with the ask already made; it still opens a cash entry, though the last entry
// on this device was by card.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, cleanup } from "@testing-library/react";
import type { LocalFinancials, StoredCard } from "../lib/localData";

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

const VISA: StoredCard = { id: "c1", type: "Visa", last4: "4821", label: "Visa •••• 4821" };

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(2026, 11, 25, 10));
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  localStorage.setItem("essa_entry_last_u1", JSON.stringify({ currency: "USD", paymentMethod: "card", cardId: "c1" }));
  account = { ...DEFAULT_DATA, income: 3000, cards: [VISA], syncChoice: { enabled: false, decidedAt: "2026-01-01T12:00:00.000Z" }, recurringModelNoticeSeen: true } as LocalFinancials;
});
afterEach(() => { cleanup(); vi.useRealTimers(); window.history.replaceState(null, "", "/"); });

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function open(address = "/") {
  window.history.replaceState(null, "", address);
  render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 10000 });
  await pass(500);
}
const goTo = async (name: string) => { fireEvent.click(screen.getAllByRole("button", { name })[0]); await pass(100); };
const pressed = (name: RegExp) => screen.getAllByRole("button", { name }).some((b) => b.getAttribute("aria-pressed") === "true");
const amount = () => document.getElementById("tx-amount") as HTMLInputElement;

it("Home's \"+ Log cash\" picks Cash and puts the cursor in the amount; the entry comes off cash, not the card", { timeout: 20000 }, async () => {
  await open();
  await goTo("+ Log cash");
  expect(pressed(/Cash$/)).toBe(true);
  expect(pressed(/Card$/)).toBe(false);
  expect(document.activeElement).toBe(amount());
  fireEvent.change(amount(), { target: { value: "12" } });
  fireEvent.click(screen.getByRole("button", { name: /\+ Add entry/ }));
  await pass(500);
  const entry = account.transactions.find((t) => t.amount === 12)!;
  expect(entry.paymentMethod).toBe("cash");
  expect(entry.cardId).toBeUndefined();
});

it("the home-screen shortcut (/?log=cash) does the same", { timeout: 20000 }, async () => {
  await open("/?log=cash");
  expect(pressed(/Cash$/)).toBe(true);
  expect(document.activeElement).toBe(amount());
});

it("each ask opens it once: coming back to My Finances later opens on the last-used card, as before", { timeout: 20000 }, async () => {
  await open();
  await goTo("+ Log cash");
  await goTo("Setup");
  await goTo("My Finances");
  expect(pressed(/Card$/)).toBe(true);
  expect(document.activeElement).not.toBe(amount());
});

it("asked again while My Finances is open: a fresh cash entry again", { timeout: 20000 }, async () => {
  await open();
  await goTo("+ Log cash");
  fireEvent.click(screen.getByRole("button", { name: /Card$/ }));
  await act(async () => { window.dispatchEvent(new Event("essa:log-cash")); });
  await pass(100);
  expect(pressed(/Cash$/)).toBe(true);
});
