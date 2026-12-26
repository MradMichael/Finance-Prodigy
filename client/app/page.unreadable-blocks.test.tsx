// When the saved data can't be opened or read, Home shows the message alone: the grey loading blocks said it was still
// loading (docs/plans/audit-small-problems.md, 5).
import { it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const SESSION = { userId: "u1", email: "u1@example.com", name: "U One" };
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
vi.mock("../lib/auth", () => ({ getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn() }));
let load: () => Promise<never>;
vi.mock("../lib/localData", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/localData")>();
  return { ...actual, loadData: vi.fn(() => load()), saveData: vi.fn(async () => {}) };
});
vi.mock("../lib/syncService", () => ({
  fetchAndMerge: vi.fn(), pullFromServer: vi.fn(), pushToServer: vi.fn(), mergeAndPush: vi.fn(),
  buildMergeNoticeText: () => ({ text: "", showReviewLink: false }),
  hasAutoPulled: () => true, markAutoPulled: vi.fn(), getLastSyncTime: () => null,
  checkEmailExists: vi.fn(async () => true), applyBackupChoice: vi.fn(),
}));

import Home from "./page";
import { DATA_UNREADABLE } from "../lib/localData";

const blocks = () => document.querySelectorAll(".animate-pulse").length;
beforeEach(() => { load = () => new Promise(() => {}); });

it("while it loads, the blocks show", () => {
  render(<Home />);
  expect(blocks()).toBeGreaterThan(0);
});

it.each([["can't be read", DATA_UNREADABLE], ["can't be opened", "DECRYPT_FAILED"]])("data that %s: the message, and no blocks", async (_name, reason) => {
  load = async () => { throw new Error(reason); };
  render(<Home />);
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(blocks()).toBe(0);
});
