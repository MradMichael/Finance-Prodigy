// A restore over saved data ESSA can't read keeps the backup choice (docs/plans/restore-keeps-backup-choice.md), so Home
// doesn't open with a box saying backup "was never a choice you made". The real load, store and restore.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

const SESSION = { userId: "u1", email: "u1@example.test", name: "U One" };
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
vi.mock("../../lib/auth", () => ({
  getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn(), updateProfile: vi.fn(),
  deleteAccount: vi.fn(), ensureFirstUserIsAdmin: vi.fn(), regenerateRecoveryCode: vi.fn(),
}));
const pull = vi.fn();
vi.mock("../../lib/syncService", async (orig) => ({
  ...(await orig<typeof import("../../lib/syncService")>()), pullFromServer: (...a: unknown[]) => pull(...a), pushToServer: vi.fn(async () => ({ ok: true, syncedAt: "2026-12-26T09:00:00.000Z" })), getLastSyncTime: () => null,
}));
vi.mock("../../lib/analytics", () => ({ isAnalyticsOptedIn: () => false, setAnalyticsOptIn: vi.fn() }));

import ProfilePage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, loadData } from "../../lib/localData";
import { activateSessionKey, encryptJSON } from "../../lib/crypto";

const ON = { enabled: true, decidedAt: "2026-12-01T12:00:00.000Z" };
const OFF = { enabled: false, decidedAt: "2026-12-02T12:00:00.000Z" };
async function brokenRecord(syncChoice: unknown) {
  localStorage.setItem("essa_data_u1", await encryptJSON(JSON.stringify({ ...DEFAULT_DATA, income: 3000, transactions: [null], syncChoice })));
}
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  activateSessionKey(new Uint8Array(32).fill(7));
  vi.spyOn(window, "confirm").mockReturnValue(true);
  pull.mockReset().mockResolvedValue({ ok: true, data: { ...DEFAULT_DATA, income: 4200, syncChoice: ON }, syncedAt: "2026-12-26T08:00:00.000Z", hasRecoveryCode: true });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function restoreFromServer() {
  render(<ThemeProvider><ProfilePage /></ThemeProvider>);
  fireEvent.click(await screen.findByRole("button", { name: /Restore from database/ }));
  await screen.findByText("✓ Data restored from database. Reloading…");
}

it("Restore from database: backup was on, and stays on", async () => {
  await brokenRecord(ON);
  await restoreFromServer();
  expect(await loadData("u1")).toMatchObject({ income: 4200, syncChoice: ON });
});

it("Restore from database: backup was off here, and the server's copy doesn't turn it on", async () => {
  await brokenRecord(OFF);
  await restoreFromServer();
  expect(await loadData("u1")).toMatchObject({ income: 4200, syncChoice: OFF });
});

it("Import from file: the same", async () => {
  await brokenRecord(OFF);
  render(<ThemeProvider><ProfilePage /></ThemeProvider>);
  await screen.findByRole("alert");
  const file = new File([JSON.stringify({ ...DEFAULT_DATA, income: 5100, syncChoice: ON })], "essa-data.json", { type: "application/json" });
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [file] } });
  await screen.findByText("✓ Data restored from file. Reloading…");
  expect(await loadData("u1")).toMatchObject({ income: 5100, syncChoice: OFF });
});
