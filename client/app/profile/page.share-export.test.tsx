// App plan item 6: in the phone app, Profile's "Download my data" opens the share sheet, keeps its "Preparing…"
// until the sheet closes, and says so in its result line when the phone couldn't share the file.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";

const SESSION = { userId: "u1", email: "u1@example.com", name: "U One" };
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("../../lib/auth", () => ({
  getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn(), updateProfile: vi.fn(),
  deleteAccount: vi.fn(), ensureFirstUserIsAdmin: vi.fn(), regenerateRecoveryCode: vi.fn(),
}));
vi.mock("../../lib/syncService", () => ({
  pushToServer: vi.fn(), pullFromServer: vi.fn(), getLastSyncTime: () => null,
  confirmOverwriteIfNeeded: vi.fn(async () => true), mergeAndPush: vi.fn(), buildMergeNoticeText: () => ({ text: "" }),
  applyBackupChoice: vi.fn(),
}));
vi.mock("../../lib/analytics", () => ({ isAnalyticsOptedIn: () => false, setAnalyticsOptIn: vi.fn() }));

import ProfilePage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, saveData, type LocalFinancials } from "../../lib/localData";
import { activateSessionKey } from "../../lib/crypto";
import { setShareForTests } from "../../lib/exportData";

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

async function open() {
  await saveData({ ...DEFAULT_DATA, income: 3000 } as LocalFinancials, "u1");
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
