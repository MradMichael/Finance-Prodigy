// Profile, when the saved data opens but can't be read (docs/plans/unreadable-data.md): the original can be downloaded
// as it was saved, and a restore keeps it. A kept copy that opens but can't be read says so and stays.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within, waitFor } from "@testing-library/react";

const SESSION = { userId: "u1", email: "u1@example.test", name: "U One" };
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("../../lib/auth", async (orig) => ({
  ...(await orig<typeof import("../../lib/auth")>()),
  getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn(), updateProfile: vi.fn(),
  deleteAccount: vi.fn(), ensureFirstUserIsAdmin: vi.fn(), regenerateRecoveryCode: vi.fn(),
}));
const pull = vi.fn();
vi.mock("../../lib/syncService", async (orig) => ({
  ...(await orig<typeof import("../../lib/syncService")>()), pullFromServer: (...a: unknown[]) => pull(...a), pushToServer: vi.fn(), getLastSyncTime: () => null,
}));
vi.mock("../../lib/analytics", () => ({ isAnalyticsOptedIn: () => false, setAnalyticsOptIn: vi.fn() }));

import ProfilePage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, loadData, saveData, listKeptCopies, isoLocalDay, type LocalFinancials } from "../../lib/localData";
import { activateSessionKey, createEnvelopes, encryptJSON } from "../../lib/crypto";

const PASSWORD = "current-password-456";
const KEY = "essa_data_u1";
const BROKEN = JSON.stringify({ ...DEFAULT_DATA, income: 3000, transactions: [null, { id: "gone", deletedAt: "2026-12-01T10:00:00.000Z" }] });
let raw: string;
let blobs: Blob[]; let names: string[];

beforeEach(async () => {
  localStorage.clear(); sessionStorage.clear(); pull.mockReset();
  const env = await createEnvelopes(PASSWORD, "u1");
  localStorage.setItem("essa_users_v1", JSON.stringify([{ id: "u1", email: SESSION.email, name: SESSION.name, pwHash: "pbkdf2:x", createdAt: "2026-10-01T00:00:00.000Z", isAdmin: true, wrappedDekPassword: env.wrappedPassword, wrappedDekRecovery: env.wrappedRecovery }]));
  activateSessionKey(env.dek);
  raw = await encryptJSON(BROKEN);
  localStorage.setItem(KEY, raw);
  blobs = []; names = [];
  Object.assign(URL, { createObjectURL: vi.fn((b: Blob) => { blobs.push(b); return "blob:essa"; }), revokeObjectURL: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const open = () => render(<ThemeProvider><ProfilePage /></ThemeProvider>);

it("says what happened, and downloads the original exactly as it was saved", async () => {
  open();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("ESSA opened your saved data but couldn't read part of it.")).toBeTruthy();
  expect(within(alert).getByText("The file holds everything as it was saved, entries you deleted included.")).toBeTruthy();
  fireEvent.click(within(alert).getByRole("button", { name: "Download the original" }));
  await waitFor(() => expect(blobs).toHaveLength(1));
  expect(await blobs[0].text()).toBe(BROKEN);
  expect(names).toEqual([`essa-data-original-${isoLocalDay(new Date())}.json`]);
  expect(localStorage.getItem(KEY)).toBe(raw);
});

it("Restore from database replaces it and keeps the original", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  pull.mockResolvedValue({ ok: true, data: { ...DEFAULT_DATA, income: 4200 }, syncedAt: "2026-12-25T08:00:00.000Z", hasRecoveryCode: false });
  open();
  fireEvent.click(await screen.findByRole("button", { name: /Restore from database/ }));
  expect(await screen.findByText("✓ Data restored from database. Reloading…")).toBeTruthy();
  expect((await loadData("u1")).income).toBe(4200);
  expect(listKeptCopies("u1").map((c) => localStorage.getItem(c.key))).toEqual([raw]);
});

it("an exported file with a broken entry isn't restored over good data", async () => {
  localStorage.clear();
  const { saveData: save } = await import("../../lib/localData");
  await save({ ...DEFAULT_DATA, income: 5000 } as LocalFinancials, "u1");
  const good = localStorage.getItem(KEY);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  open();
  await screen.findByRole("button", { name: /Download my data/ });
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File([BROKEN], "essa.json", { type: "application/json" })] } });
  expect(await screen.findByText("✗ Couldn't restore that file. Nothing was changed.")).toBeTruthy();
  expect(localStorage.getItem(KEY)).toBe(good);
});

it("a kept copy that opens but can't be read says so, and is still kept", async () => {
  const kept = "essa_unreadable_u1_2026-12-25T09:00:00.000Z";
  localStorage.setItem(kept, raw);
  localStorage.removeItem(KEY);
  await saveData({ ...DEFAULT_DATA, income: 4200 } as LocalFinancials, "u1");
  open();
  fireEvent.change(await screen.findByLabelText("Password it was locked with", { exact: true, selector: "input" }), { target: { value: PASSWORD } });
  fireEvent.click(screen.getByRole("button", { name: "Open and merge" }));
  expect(await screen.findByText("This copy opened, but ESSA couldn't read part of it. It's still kept here: try again after ESSA updates.")).toBeTruthy();
  expect(localStorage.getItem(kept)).toBe(raw);
  expect((await loadData("u1")).income).toBe(4200);
});

it("opens Advanced, where Restore from database is", async () => {
  open();
  await screen.findByRole("alert");
  await waitFor(() => expect(screen.getByRole("button", { name: "Advanced: replace one copy with the other" }).getAttribute("aria-expanded")).toBe("true"));
});

it("a refused import keeps no copy, however often it's tried", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  open();
  await screen.findByRole("alert");
  for (let i = 0; i < 2; i++) {
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File([BROKEN], "essa.json", { type: "application/json" })] } });
    expect(await screen.findByText("✗ Couldn't restore that file. Nothing was changed.")).toBeTruthy();
  }
  expect(listKeptCopies("u1")).toEqual([]);
  expect(localStorage.getItem(KEY)).toBe(raw);
});
