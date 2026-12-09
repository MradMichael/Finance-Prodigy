// TODO 153 (owner, 2026-12-09): Push is gone; its case is Merge's with no backup (D2), and Merge needs backup on (F2).
// TODO 154 (owner, 2026-12-07), Profile's half: Push, Merge and turning backup on, each met by the server's build floor,
// say S2; by its schema floor, S1 (as a backup from newer code always has). Turning backup on said "the first upload
// failed: unknown error" for either (the owner's rule, carried to a place the plan didn't list). The harness is
// page.newer-backup.test.tsx's.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

const SESSION = { userId: "u1", email: "u1@example.test", name: "U One" };
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
vi.mock("../../lib/auth", () => ({
  getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn(), updateProfile: vi.fn(),
  deleteAccount: vi.fn(), ensureFirstUserIsAdmin: vi.fn(), regenerateRecoveryCode: vi.fn(),
}));
const push = vi.fn();
const merge = vi.fn();
const choose = vi.fn();
vi.mock("../../lib/syncService", async (o) => ({
  ...(await o<typeof import("../../lib/syncService")>()),
  pushToServer: (...a: unknown[]) => push(...a), mergeAndPush: (...a: unknown[]) => merge(...a),
  pullFromServer: vi.fn(), getLastSyncTime: () => null, applyBackupChoice: (...a: unknown[]) => choose(...a),
}));
vi.mock("../../lib/analytics", () => ({ isAnalyticsOptedIn: () => false, setAnalyticsOptIn: vi.fn() }));

import ProfilePage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { activateSessionKey } from "../../lib/crypto";
import { saveData, DEFAULT_DATA, type LocalFinancials } from "../../lib/localData";

const S1 = "Your backup was saved by a newer version of ESSA, so this device has stopped syncing. Reload ESSA to update it. Until then, changes stay on this device.";
const S2 = "This version of ESSA is out of date, so this device has stopped syncing. Reload ESSA to update it. Until then, changes stay on this device.";

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  activateSessionKey(new Uint8Array(32).fill(7));
  push.mockReset(); merge.mockReset(); choose.mockReset();
});
afterEach(cleanup);

const ON = { ...DEFAULT_DATA, income: 3000, syncChoice: { enabled: true, decidedAt: "2026-12-01T09:00:00.000Z" } } as LocalFinancials;

it("Merge with no backup, its upload met by the build floor: S2", async () => {
  await saveData(ON, SESSION.userId);
  merge.mockResolvedValue({ ok: false, error: "No data on server yet.", notFound: true });
  push.mockResolvedValue({ ok: false, outdatedBuild: true });
  render(<ThemeProvider><ProfilePage /></ThemeProvider>);
  fireEvent.click(await screen.findByRole("button", { name: /Merge/ }));
  expect(await screen.findByText(S2)).toBeTruthy();
});

it("Merge, met by the build floor: S2", async () => {
  await saveData(ON, SESSION.userId);
  merge.mockResolvedValue({ ok: false, outdatedBuild: true });
  render(<ThemeProvider><ProfilePage /></ThemeProvider>);
  fireEvent.click(await screen.findByRole("button", { name: /Merge/ }));
  expect(await screen.findByText(S2)).toBeTruthy();
});

it("turning backup on, met by either floor: its sentence, not \"unknown error\"", async () => {
  for (const [result, said] of [[{ ok: false, outdatedBuild: true }, S2], [{ ok: false, newerVersion: true }, S1]] as const) {
    cleanup();
    const off = { ...DEFAULT_DATA, income: 3000, syncChoice: { enabled: false, decidedAt: "2026-12-01T09:00:00.000Z" } } as LocalFinancials;
    await saveData(off, SESSION.userId);
    choose.mockResolvedValue({ data: { ...off, syncChoice: { enabled: true, decidedAt: "2026-12-07T09:00:00.000Z" } }, result });
    render(<ThemeProvider><ProfilePage /></ThemeProvider>);
    fireEvent.click(await screen.findByRole("switch", { name: "Automatic backup to ESSA's server" })); // not analytics' switch
    expect(await screen.findByText(said)).toBeTruthy();
    expect(screen.queryByText(/unknown error/)).toBeNull();
  }
});
