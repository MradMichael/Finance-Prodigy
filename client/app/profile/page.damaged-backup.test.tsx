// Profile's backup switch over a backup that can't be read (docs/plans/damaged-backup-kept.md): nothing is uploaded, and
// it says why and what to do, not that the upload "will retry".
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

const SESSION = { userId: "u1", email: "u1@example.com", name: "U One" };
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
vi.mock("../../lib/auth", () => ({
  getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn(), updateProfile: vi.fn(),
  deleteAccount: vi.fn(), ensureFirstUserIsAdmin: vi.fn(), regenerateRecoveryCode: vi.fn(), getRecoveryTokenForSync: vi.fn(async () => undefined),
}));
vi.mock("../../lib/analytics", () => ({ isAnalyticsOptedIn: () => false, setAnalyticsOptIn: vi.fn() }));

import ProfilePage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { saveData, DEFAULT_DATA, type LocalFinancials } from "../../lib/localData";
import { activateSessionKey } from "../../lib/crypto";

let calls: string[];
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  activateSessionKey(new Uint8Array(32).fill(7));
  sessionStorage.setItem("essa_st_v1", "tok");
  localStorage.setItem("essa_last_sync_u1", "2026-12-26T08:00:00.000Z");
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    calls.push(url);
    return new Response(JSON.stringify({ ok: true, data: { foo: 1 }, syncedAt: "2026-12-26T08:00:00.000Z", hasRecoveryCode: true }), { status: 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("turning the switch on says the copy can't be read and how to replace it", async () => {
  await saveData({ ...DEFAULT_DATA, income: 3000, syncChoice: { enabled: false, decidedAt: "2026-12-01T12:00:00.000Z" } } as LocalFinancials, "u1");
  render(<ThemeProvider><ProfilePage /></ThemeProvider>);
  fireEvent.click(await screen.findByRole("switch", { name: /automatic backup/i }));
  expect(await screen.findByText(/ESSA can't read your backup on the server.*turn backup off and choose to delete the server copy, then turn it on again/)).toBeTruthy();
  expect(screen.queryByText(/will retry after your next change/)).toBeNull();
  expect(calls.filter((c) => c === "/api/sync/push")).toEqual([]);
});
