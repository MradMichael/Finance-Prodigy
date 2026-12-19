// Profile's delete warning (docs/plans/delete-clears-key.md; owner's pick, 18 Dec 2026: nothing for an account that never
// synced). The alert about a copy that may still be on the server shows only when the server delete wasn't confirmed
// AND this device had synced.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import type { LocalFinancials } from "../../lib/localData";

const SESSION = { userId: "u1", email: "u1@example.test", name: "Quartz Lantern" };
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
const deleteAccount = vi.fn();
vi.mock("../../lib/auth", () => ({
  getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn(), updateProfile: vi.fn(),
  deleteAccount: (...a: unknown[]) => deleteAccount(...a), ensureFirstUserIsAdmin: vi.fn(), regenerateRecoveryCode: vi.fn(),
}));
vi.mock("../../lib/syncService", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../lib/syncService")>();
  return { ...real, pushToServer: vi.fn(), pullFromServer: vi.fn(), getLastSyncTime: () => null, applyBackupChoice: vi.fn() };
});
vi.mock("../../lib/analytics", () => ({ isAnalyticsOptedIn: () => false, setAnalyticsOptIn: vi.fn() }));

import ProfilePage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, saveData } from "../../lib/localData";
import { activateSessionKey } from "../../lib/crypto";

beforeEach(async () => {
  localStorage.clear(); sessionStorage.clear();
  ROUTER.push.mockReset(); deleteAccount.mockReset();
  activateSessionKey(new Uint8Array(32).fill(7));
  await saveData({ ...DEFAULT_DATA, income: 3000 } as LocalFinancials, "u1");
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function deleteIt() {
  render(<ThemeProvider><ProfilePage /></ThemeProvider>);
  await screen.findByRole("button", { name: /Download my data/ });
  fireEvent.click(screen.getByRole("button", { name: "Delete account & all data" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Type delete to confirm" }), { target: { value: "delete" } });
  fireEvent.click(screen.getByRole("button", { name: "Delete permanently" }));
  await waitFor(() => expect(ROUTER.push).toHaveBeenCalledWith("/sign-in"));
}

it("never synced: no warning about a server copy, even when the server can't be reached", async () => {
  const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});
  deleteAccount.mockResolvedValue({ serverCleanupOk: false, everSynced: false });
  await deleteIt();
  expect(alertSpy).not.toHaveBeenCalled();
});

it("synced from this device: the warning still shows when the server delete wasn't confirmed", async () => {
  const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});
  deleteAccount.mockResolvedValue({ serverCleanupOk: false, everSynced: true });
  await deleteIt();
  expect(alertSpy).toHaveBeenCalledTimes(1);
  expect(String(alertSpy.mock.calls[0][0])).toContain("a copy may still exist on the server");
});

it("server delete confirmed: no warning", async () => {
  const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});
  deleteAccount.mockResolvedValue({ serverCleanupOk: true, everSynced: true });
  await deleteIt();
  expect(alertSpy).not.toHaveBeenCalled();
});
