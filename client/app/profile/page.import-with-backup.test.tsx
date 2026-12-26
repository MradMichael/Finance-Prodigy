// Import from file on Profile with backup on (docs/plans/import-replaces-backup.md): it asks once it knows what goes,
// replaces the backup too, and says what happened. With backup off it changes this device only. The real store and sync
// code; the server is a stand-in that keeps what it's sent.
import { it, expect, vi, beforeEach, afterEach, type MockInstance } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

const SESSION = { userId: "u1", email: "u1@example.test", name: "U One" };
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
vi.mock("../../lib/auth", () => ({
  getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn(), updateProfile: vi.fn(),
  deleteAccount: vi.fn(), ensureFirstUserIsAdmin: vi.fn(), regenerateRecoveryCode: vi.fn(), getRecoveryTokenForSync: vi.fn(async () => undefined),
}));
vi.mock("../../lib/analytics", () => ({ isAnalyticsOptedIn: () => false, setAnalyticsOptIn: vi.fn() }));

import ProfilePage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, loadData, saveData, type LocalFinancials, type StoredTransaction } from "../../lib/localData";
import { getLastSyncTime } from "../../lib/syncService";
import { activateSessionKey, encryptJSON } from "../../lib/crypto";

const T1 = "2026-12-26T08:00:00.000Z";
const ON = { enabled: true, decidedAt: "2026-12-01T12:00:00.000Z" };
const OFF = { enabled: false, decidedAt: "2026-12-02T12:00:00.000Z" };
const tx = (id: string) => ({ id, amount: 20, currency: "USD", bucket: "WANTS", description: id, date: "2026-12-20", paymentMethod: "cash", createdAt: T1, updatedAt: T1 }) as unknown as StoredTransaction;
const account = (over: Partial<LocalFinancials>, ...t: string[]) => ({ ...DEFAULT_DATA, income: 3000, transactions: t.map(tx), ...over }) as LocalFinancials;

let copy: unknown;
let calls: string[];
let ask: MockInstance<(message?: string) => boolean>;
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  activateSessionKey(new Uint8Array(32).fill(7));
  sessionStorage.setItem("essa_st_v1", "tok");
  localStorage.setItem("essa_last_sync_u1", T1);
  ask = vi.spyOn(window, "confirm").mockReturnValue(true);
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    calls.push(url);
    const answer = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (url === "/api/sync/pull") return answer({ ok: true, data: copy, syncedAt: T1, hasRecoveryCode: true });
    if (url === "/api/sync/push") { copy = JSON.parse(String(init.body)).data; return answer({ ok: true, syncedAt: "2026-12-26T09:00:00.000Z" }); }
    return new Response("{}", { status: 404 });
  }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function importFile(data: unknown) {
  render(<ThemeProvider><ProfilePage /></ThemeProvider>);
  await screen.findByRole("button", { name: /Download my data/ });
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File([JSON.stringify(data)], "essa-data.json", { type: "application/json" })] } });
}
const live = (d: LocalFinancials) => d.transactions.map((t) => t.id);

it("asks with what goes, then this device and the backup are both the file", async () => {
  await saveData(account({ syncChoice: ON }, "lunch", "shoes"), "u1");
  copy = account({ syncChoice: ON }, "lunch", "shoes", "fuel");
  await importFile(account({ income: 2000 }, "lunch"));
  expect(await screen.findByText("✓ Data restored from file, on this device and in your backup. Reloading…")).toBeTruthy();
  expect(ask).toHaveBeenCalledTimes(1);
  expect(ask.mock.calls[0][0]).toContain("2 entries that aren't in the file will be removed.");
  expect(ask.mock.calls[0][0]).toContain("Download my data");
  expect(live(await loadData("u1"))).toEqual(["lunch"]);
  expect(copy).toMatchObject({ income: 2000, syncChoice: ON });
  expect(live(copy as LocalFinancials)).toEqual(["lunch"]);
});

it("Cancel changes nothing", async () => {
  ask.mockReturnValue(false);
  await saveData(account({ syncChoice: ON }, "lunch", "shoes"), "u1");
  const there = copy = account({ syncChoice: ON }, "lunch", "shoes");
  await importFile(account({}, "lunch"));
  await vi.waitFor(() => expect(ask).toHaveBeenCalled());
  await screen.findByText("📁 Import from file");
  expect(live(await loadData("u1"))).toEqual(["lunch", "shoes"]);
  expect(copy).toBe(there);
});

it("a backup that can't be read stops it before the question", async () => {
  await saveData(account({ syncChoice: ON }, "lunch", "shoes"), "u1");
  copy = { foo: 1 };
  await importFile(account({}, "lunch"));
  expect(await screen.findByText(/^✗ ESSA couldn't read your backup on the server\. It's still there, unchanged\. Nothing was changed\./)).toBeTruthy();
  expect(ask).not.toHaveBeenCalled();
  expect(live(await loadData("u1"))).toEqual(["lunch", "shoes"]);
});

it("over saved data that can't be read, with backup on: the backup's entries are counted, and the original is kept", async () => {
  const raw = await encryptJSON(JSON.stringify({ ...account({ syncChoice: ON }), transactions: [null] }));
  localStorage.setItem("essa_data_u1", raw);
  copy = account({ syncChoice: ON }, "lunch", "shoes");
  await importFile(account({}, "lunch"));
  expect(await screen.findByText(/^✓ Data restored from file, on this device and in your backup/)).toBeTruthy();
  expect(ask.mock.calls[0][0]).toContain("1 entry that isn't in the file will be removed.");
  expect(await loadData("u1")).toMatchObject({ syncChoice: ON });
  expect(Object.keys(localStorage).filter((k) => k.startsWith("essa_unreadable_u1_")).map((k) => localStorage.getItem(k))).toEqual([raw]);
});

it("with backup off, only this device changes, and a later backup won't take the file for newer than the copy", async () => {
  await saveData(account({ syncChoice: OFF }, "lunch", "shoes"), "u1");
  const there = copy = account({ syncChoice: ON }, "lunch", "shoes");
  await importFile(account({}, "lunch"));
  expect(await screen.findByText("✓ Data restored from file. Reloading…")).toBeTruthy();
  expect(calls).toEqual([]);
  expect(copy).toBe(there);
  expect(live(await loadData("u1"))).toEqual(["lunch"]);
  expect(getLastSyncTime("u1")).toBeNull();
  expect(localStorage.getItem("essa_last_sync_u1")).not.toBeNull(); // Delete account still knows this device has synced
});

it("a broken file, with backup on, changes nothing", async () => {
  await saveData(account({ syncChoice: ON }, "lunch"), "u1");
  copy = account({ syncChoice: ON }, "lunch");
  await importFile({ ...account({}), transactions: [null] });
  expect(await screen.findByText("✗ Couldn't restore that file. Nothing was changed.")).toBeTruthy();
  expect(ask).not.toHaveBeenCalled();
});

// docs/plans/import-file-date.md
const local = (iso: string) => new Date(iso).toLocaleString("en-GB");

it("with backup off, the question gives the newest change in the file, not this device's last sync", async () => {
  await saveData(account({ syncChoice: OFF }, "lunch", "shoes"), "u1");
  const saved = "2026-12-18T14:03:00.000Z";
  const file = account({}, "lunch");
  file.transactions = file.transactions.map((t) => ({ ...t, createdAt: saved, updatedAt: saved }));
  await importFile(file);
  await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
  const question = String(ask.mock.calls[0][0]);
  expect(question).toContain(`The newest change in the file is from ${local(saved)}.`);
  expect(question).not.toContain(local(T1));
  expect(question).not.toMatch(/last synced/i);
  expect(question).toContain("Anything changed on this device after the file was saved will be lost.");
});

it("and says no date when the file holds none", async () => {
  await saveData(account({ syncChoice: OFF }, "lunch"), "u1");
  const file = account({}, "lunch");
  file.transactions = file.transactions.map(({ createdAt: _c, updatedAt: _u, ...t }) => t as StoredTransaction);
  await importFile(file);
  await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
  expect(String(ask.mock.calls[0][0])).not.toMatch(/newest change|last synced|\d{4}/i);
});
