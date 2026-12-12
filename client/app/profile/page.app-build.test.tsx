// App plan items 6 and 7 in Profile. Item 6: in the phone app, "Download my data" opens the share sheet, keeps its
// "Preparing…" until the sheet closes, and says so when the phone couldn't share the file. Item 7: a sync stop says
// to update ESSA from Google Play, since a reload can't update an app.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";

const SESSION = { userId: "u1", email: "u1@example.com", name: "U One" };
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("../../lib/auth", () => ({
  getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn(), updateProfile: vi.fn(),
  deleteAccount: vi.fn(), ensureFirstUserIsAdmin: vi.fn(), regenerateRecoveryCode: vi.fn(),
}));
const merge = vi.fn();
vi.mock("../../lib/syncService", () => ({
  pushToServer: vi.fn(), pullFromServer: vi.fn(), getLastSyncTime: () => null,
  NEWER_BACKUP_MESSAGE: "website newer", OUTDATED_BUILD_MESSAGE: "website outdated",
  confirmOverwriteIfNeeded: vi.fn(async () => true), mergeAndPush: (...a: unknown[]) => merge(...a), buildMergeNoticeText: () => ({ text: "" }),
  applyBackupChoice: vi.fn(),
}));
vi.mock("../../lib/analytics", () => ({ isAnalyticsOptedIn: () => false, setAnalyticsOptIn: vi.fn() }));

import ProfilePage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, saveData, type LocalFinancials } from "../../lib/localData";
import { activateSessionKey } from "../../lib/crypto";
import { setShareForTests } from "../../lib/exportData";
import { APP_UPDATE } from "../../lib/appUpdate";

const savedTarget = process.env.NEXT_PUBLIC_ESSA_TARGET;
let finish: (r: "shared" | "cancelled" | "failed") => void = () => {};
let asked = 0;
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  activateSessionKey(new Uint8Array(32).fill(7));
  process.env.NEXT_PUBLIC_ESSA_TARGET = "app";
  asked = 0;
  setShareForTests(() => { asked++; return new Promise((r) => { finish = r; }); });
});
afterEach(() => {
  cleanup(); setShareForTests(null);
  if (savedTarget === undefined) delete process.env.NEXT_PUBLIC_ESSA_TARGET; else process.env.NEXT_PUBLIC_ESSA_TARGET = savedTarget;
});

async function open(extra: Partial<LocalFinancials> = {}) {
  await saveData({ ...DEFAULT_DATA, income: 3000, ...extra } as LocalFinancials, "u1");
  render(<ThemeProvider><ProfilePage /></ThemeProvider>);
  return screen.findByRole("button", { name: /Download my data/ });
}

it("waits for the share sheet, then says nothing when it was shared", async () => {
  fireEvent.click(await open());
  await screen.findByRole("button", { name: /Preparing/ });
  await waitFor(() => expect(asked).toBe(1));
  await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
  expect(screen.getByRole("button", { name: /Preparing/ })).toBeTruthy(); // the sheet is still open
  await act(async () => { finish("shared"); });
  await screen.findByRole("button", { name: /Download my data/ });
  expect(screen.queryByText(/couldn't open the share sheet/)).toBeNull();
});

it("says so when the phone couldn't share the file", async () => {
  fireEvent.click(await open());
  await waitFor(() => expect(asked).toBe(1));
  await act(async () => { finish("failed"); });
  await waitFor(() => expect(document.body.textContent).toContain("couldn't open the share sheet"));
});

it("a Merge refused by the server's build floor says to update from Google Play", async () => {
  merge.mockResolvedValue({ ok: false, outdatedBuild: true });
  await open({ syncChoice: { enabled: true, decidedAt: "2026-12-01T09:00:00.000Z" } });
  fireEvent.click(screen.getByRole("button", { name: /⇄ Merge/ }));
  await waitFor(() => expect(document.body.textContent).toContain(APP_UPDATE.outdated));
  expect(document.body.textContent).not.toContain("website outdated");
});

it("a Merge that met a backup from a newer version says the same", async () => {
  merge.mockResolvedValue({ ok: false, newerVersion: true });
  await open({ syncChoice: { enabled: true, decidedAt: "2026-12-01T09:00:00.000Z" } });
  fireEvent.click(screen.getByRole("button", { name: /⇄ Merge/ }));
  await waitFor(() => expect(document.body.textContent).toContain(APP_UPDATE.newer));
});
