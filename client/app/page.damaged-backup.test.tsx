// Home, when the backup on the server can't be read (docs/plans/damaged-backup-kept.md): the notice stays, nothing is
// uploaded over the copy, and it goes once the copy opens again. The real sync code; the server is a stand-in.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, cleanup } from "@testing-library/react";
import type { LocalFinancials } from "../lib/localData";

const SESSION = { userId: "u1", email: "u1@example.com", name: "U One" };
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
vi.mock("../lib/auth", () => ({ getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn(), getRecoveryTokenForSync: vi.fn(async () => undefined) }));
let seed: LocalFinancials;
vi.mock("../lib/localData", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/localData")>();
  return { ...actual, loadData: vi.fn(async () => seed), saveData: vi.fn(async () => {}) };
});

import Home from "./page";
import { DEFAULT_DATA } from "../lib/localData";
import { RELEASES, SEEN_KEY } from "../lib/whatsNew";

const NOTICE = /ESSA can't read your backup on the server, so this device has stopped uploading to it/;
const T1 = "2026-12-26T08:00:00.000Z";
const ON = { enabled: true, decidedAt: "2026-12-01T12:00:00.000Z" };
let copy: unknown;
let calls: string[];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear(); sessionStorage.clear();
  localStorage.setItem(SEEN_KEY, RELEASES[0].id);
  localStorage.setItem("essa_last_sync_u1", T1);
  localStorage.setItem("essa_auto_pull_done_u1", "1");
  sessionStorage.setItem("essa_st_v1", "tok");
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    calls.push(url);
    const answer = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (url === "/api/sync/pull") return answer({ ok: true, data: copy, syncedAt: T1, hasRecoveryCode: true });
    if (url === "/api/auth/check-email") return answer({ exists: true });
    return answer({ ok: true, syncedAt: T1 });
  }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const pushes = () => calls.filter((c) => c === "/api/sync/push").length;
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

it("says so, and a change made after it isn't uploaded over the copy", { timeout: 20000 }, async () => {
  copy = { foo: 1 };
  seed = { ...DEFAULT_DATA, income: 3000, syncChoice: ON } as LocalFinancials;
  await open();
  expect(await screen.findByText(NOTICE)).toBeTruthy();
  await addWish("Amber stool");
  await act(async () => { await vi.advanceTimersByTimeAsync(20 * 60_000); });
  expect(pushes()).toBe(0);
  expect(screen.getByText(NOTICE)).toBeTruthy();
  expect(screen.queryByText(/ESSA will try again/)).toBeNull();
});

it("the notice goes, and uploads start again, once the copy opens", { timeout: 20000 }, async () => {
  copy = { foo: 1 };
  seed = { ...DEFAULT_DATA, income: 3000, syncChoice: ON } as LocalFinancials;
  await open();
  await screen.findByText(NOTICE);
  copy = { ...DEFAULT_DATA, income: 2900 };
  await act(async () => { await vi.advanceTimersByTimeAsync(61_000); window.dispatchEvent(new Event("focus")); await vi.advanceTimersByTimeAsync(100); });
  await waitFor(() => expect(screen.queryByText(NOTICE)).toBeNull());
  await addWish("Brass lamp");
  await waitFor(() => expect(pushes()).toBeGreaterThan(0));
});

it("Keep backing up over a damaged copy uploads nothing and says so", { timeout: 20000 }, async () => {
  copy = { foo: 1 };
  seed = { ...DEFAULT_DATA, income: 3000 } as LocalFinancials;
  await open();
  fireEvent.click(await screen.findByRole("button", { name: /keep backing up/i }));
  // A dialog that's open or just closing keeps its own copy of what's announced, for a screen reader (A11Y-03).
  expect(await screen.findByText(NOTICE, { selector: "span" })).toBeTruthy();
  expect(pushes()).toBe(0);
});
