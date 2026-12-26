// Home, when the saved data opens but can't be read (docs/plans/unreadable-data.md): the real load and the real store.
// It says so with the way out, shows no empty account, and saves and uploads nothing.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";

const SESSION = { userId: "u1", email: "u1@example.com", name: "U One" };
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
vi.mock("../lib/auth", () => ({ getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn() }));
const pull = vi.fn();
const push = vi.fn();
vi.mock("../lib/syncService", () => ({
  fetchAndMerge: vi.fn(), pullFromServer: (...a: unknown[]) => pull(...a), pushToServer: (...a: unknown[]) => push(...a), mergeAndPush: vi.fn(),
  buildMergeNoticeText: () => ({ text: "", showReviewLink: false }), recordRestoreStored: vi.fn(),
  hasAutoPulled: () => false, markAutoPulled: vi.fn(), getLastSyncTime: () => null, sealAheadForServer: vi.fn(),
  checkEmailExists: vi.fn(async () => true), applyBackupChoice: vi.fn(),
}));

import Home from "./page";
import { DEFAULT_DATA } from "../lib/localData";
import { activateSessionKey, encryptJSON } from "../lib/crypto";

const KEY = "essa_data_u1";
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); pull.mockReset(); push.mockReset(); activateSessionKey(new Uint8Array(32).fill(7)); });
afterEach(() => { vi.clearAllMocks(); });

it("says what happened and what to do, and leaves the stored data alone", async () => {
  const raw = await encryptJSON(JSON.stringify({ ...DEFAULT_DATA, income: 3000, transactions: [null] }));
  localStorage.setItem(KEY, raw);
  render(<Home />);
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("ESSA opened your saved data but couldn't read part of it.")).toBeTruthy();
  expect(within(alert).getByText("Nothing has been deleted, and ESSA won't save over it. Reload first: an update may fix it. If it doesn't, Profile lets you download the original, restore your backup or import an exported file.")).toBeTruthy();
  expect(within(alert).getByRole("link", { name: "Open Profile" }).getAttribute("href")).toBe("/profile");
  await new Promise((r) => setTimeout(r, 300));
  expect(screen.queryByRole("button", { name: "Setup" })).toBeNull();
  expect(localStorage.getItem(KEY)).toBe(raw);
  expect(pull).not.toHaveBeenCalled();
  expect(push).not.toHaveBeenCalled();
});

it("an empty account whose backup can't be read opens, and says the backup is still there", { timeout: 20000 }, async () => {
  const text = "ESSA couldn't read your backup on the server. It's still there, unchanged.";
  pull.mockResolvedValue({ ok: false, unreadable: true, error: text });
  render(<Home />);
  expect(await screen.findByText(text, undefined, { timeout: 10000 })).toBeTruthy();
  // Opening saves the month's figures, for real. The test waits for that save: one still running after the test's
  // window is gone fails the whole run.
  await waitFor(() => expect(localStorage.getItem(KEY)).not.toBeNull(), { timeout: 10000 });
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
});
