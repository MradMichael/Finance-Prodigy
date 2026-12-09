// TODO 153 (owner, 2026-12-09), Profile's half.
// D1: Push is gone. The last resort is the backup switch (turn off and delete the server copy, then on again), said
// under Merge (H): the two steps, what comes back to the other devices, and whose recovery code restores the backup.
// D2: with no backup, Merge uploads this device's copy, based on 1970 so a copy made meanwhile is refused, not
// replaced; Restore with no backup says there's nothing to restore.
// F1: the switch's failed-upload line carries E, which points to Merge.
// F2: while backup is off, nothing uploads: Merge is off, with a line, and its handler refuses too.
// The harness is page.upload-floor.test.tsx's.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";

const SESSION = { userId: "u1", email: "u1@example.test", name: "U One" };
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
vi.mock("../../lib/auth", () => ({
  getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn(), updateProfile: vi.fn(),
  deleteAccount: vi.fn(), ensureFirstUserIsAdmin: vi.fn(), regenerateRecoveryCode: vi.fn(),
}));
const push = vi.fn();
const merge = vi.fn();
const pull = vi.fn();
const choose = vi.fn();
vi.mock("../../lib/syncService", async (o) => ({
  ...(await o<typeof import("../../lib/syncService")>()),
  pushToServer: (...a: unknown[]) => push(...a), mergeAndPush: (...a: unknown[]) => merge(...a),
  pullFromServer: (...a: unknown[]) => pull(...a), getLastSyncTime: () => null,
  applyBackupChoice: (...a: unknown[]) => choose(...a), confirmOverwriteIfNeeded: vi.fn(async () => true),
  recordMergeStored: vi.fn(),
}));
vi.mock("../../lib/analytics", () => ({ isAnalyticsOptedIn: () => false, setAnalyticsOptIn: vi.fn() }));

import ProfilePage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { activateSessionKey } from "../../lib/crypto";
import { saveData, DEFAULT_DATA, type LocalFinancials } from "../../lib/localData";
import { PUSH_NOT_RECORDED } from "../../lib/storageNotices";

const E = "Your backup has changed since this device last synced. Use Merge to combine the two.";
// The owner's two additions before merge (2026-12-09): what comes back to the other devices, then caveat 3 last, so
// "it" in the second sentence still reads as the new backup.
const H = "To make your backup this device's copy instead, turn backup off with \"Turn off and delete the server copy\", then turn it on again: this device's copy is uploaded as the new backup. Your other devices merge with it at their next sync, so anything they added or deleted comes back. The recovery code that restores your backup becomes this device's.";
const MERGED_NO_BACKUP = "✓ There was no backup on the server, so this device's copy is now your backup.";
const NOTHING_TO_RESTORE = "✗ There's no backup on the server yet, so there's nothing to restore.";
const MERGE_OFF = "Merge is off while backup is off. Turn backup on to merge with your backup.";
const NO_COPY = { ok: false, error: "No data on server yet.", notFound: true };

const withChoice = (enabled: boolean) => ({ ...DEFAULT_DATA, income: 3000, syncChoice: { enabled, decidedAt: "2026-12-01T09:00:00.000Z" } } as LocalFinancials);
const ON = withChoice(true);
const OFF = withChoice(false);
const show = () => render(<ThemeProvider><ProfilePage /></ThemeProvider>);
const mergeButton = () => screen.findByRole("button", { name: /⇄ Merge/ }) as Promise<HTMLButtonElement>;

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  activateSessionKey(new Uint8Array(32).fill(7));
  push.mockReset(); merge.mockReset(); pull.mockReset(); choose.mockReset();
});
afterEach(cleanup);

describe("D1: Push is gone, and the last resort is said under Merge", () => {
  it("no Push button and no Push line; Merge and Restore stay", async () => {
    await saveData(ON, SESSION.userId);
    show();
    await mergeButton();
    expect(screen.queryByRole("button", { name: /Push/ })).toBeNull();
    expect(screen.queryByText(/Push this device/)).toBeNull();
    expect(screen.getByRole("button", { name: /Restore from database/ })).toBeTruthy();
  });
  it("H sits under the Merge button, in the Advanced section", async () => {
    await saveData(ON, SESSION.userId);
    show();
    const button = await mergeButton();
    const help = screen.getByText(H);
    expect(button.compareDocumentPosition(help) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.getElementById("advanced-sync")!.contains(help)).toBe(true);
  });
});

describe("F2: Merge is off while backup is off", () => {
  it("backup off: Merge is disabled, and its line shows and describes it", async () => {
    await saveData(OFF, SESSION.userId);
    show();
    const button = await mergeButton();
    await waitFor(() => expect(button.disabled).toBe(true));
    const line = screen.getByText(MERGE_OFF);
    expect(line.id).not.toBe("");
    expect((button.getAttribute("aria-describedby") ?? "").split(" ")).toContain(line.id);
  });
  it("undecided is off too, as the switch shows it", async () => {
    await saveData({ ...DEFAULT_DATA, income: 3000 } as LocalFinancials, SESSION.userId);
    show();
    const button = await mergeButton();
    await waitFor(() => expect(button.disabled).toBe(true));
    expect(screen.getByText(MERGE_OFF)).toBeTruthy();
  });
  it("backup on: Merge is enabled, and the line isn't there", async () => {
    await saveData(ON, SESSION.userId);
    show();
    await screen.findByRole("switch", { name: "Automatic backup to ESSA's server" });
    expect((await mergeButton()).disabled).toBe(false);
    expect(screen.queryByText(MERGE_OFF)).toBeNull();
  });
  it("turning backup off on this page turns Merge off", async () => {
    await saveData(ON, SESSION.userId);
    choose.mockResolvedValue({ data: OFF, result: null });
    show();
    fireEvent.click(await screen.findByRole("switch", { name: "Automatic backup to ESSA's server" }));
    fireEvent.click(screen.getByRole("button", { name: /Turn off, keep the existing copy/ }));
    const button = await mergeButton();
    await waitFor(() => expect(button.disabled).toBe(true));
    expect(screen.getByText(MERGE_OFF)).toBeTruthy();
  });
  it("the handler refuses too, reading this device's choice when pressed", async () => {
    await saveData(ON, SESSION.userId);
    show();
    await screen.findByRole("switch", { name: "Automatic backup to ESSA's server" });
    const button = await mergeButton();
    await waitFor(() => expect(button.disabled).toBe(false));
    await saveData(OFF, SESSION.userId); // turned off elsewhere on this device after the page read it
    fireEvent.click(button);
    expect((await screen.findAllByText(MERGE_OFF)).length).toBeGreaterThan(0);
    expect(merge).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });
});

describe("D2: no backup", () => {
  it("Merge uploads this device's copy, based on 1970, and says so", async () => {
    await saveData(ON, SESSION.userId);
    merge.mockResolvedValue(NO_COPY);
    push.mockResolvedValue({ ok: true, syncedAt: "2026-12-09T10:00:00.000Z" });
    show();
    const button = await mergeButton();
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    expect(await screen.findByText(MERGED_NO_BACKUP)).toBeTruthy();
    expect(push).toHaveBeenCalledTimes(1);
    const [email, data, opts] = push.mock.calls[0] as [string, LocalFinancials, { baseSyncedAt?: string }];
    expect(email).toBe(SESSION.email);
    expect(data.income).toBe(3000);
    expect(opts).toMatchObject({ baseSyncedAt: "1970-01-01T00:00:00.000Z" });
  });
  it("when this device couldn't note the time, it says that too", async () => {
    await saveData(ON, SESSION.userId);
    merge.mockResolvedValue(NO_COPY);
    push.mockResolvedValue({ ok: true, syncedAt: "2026-12-09T10:00:00.000Z", notRecorded: true });
    show();
    const button = await mergeButton();
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    expect(await screen.findByText(MERGED_NO_BACKUP + " " + PUSH_NOT_RECORDED)).toBeTruthy();
  });
  it("a backup made meanwhile: refused, E, and nothing replaced", async () => {
    await saveData(ON, SESSION.userId);
    merge.mockResolvedValue(NO_COPY);
    push.mockResolvedValue({ ok: false, conflict: true, error: E });
    show();
    const button = await mergeButton();
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    expect(await screen.findByText("✗ " + E)).toBeTruthy();
    expect(push).toHaveBeenCalledTimes(1);
  });
  it("Merge failing for another reason uploads nothing", async () => {
    await saveData(ON, SESSION.userId);
    merge.mockResolvedValue({ ok: false, error: "The server had a problem (error 502). Try again in a minute." });
    show();
    const button = await mergeButton();
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    expect(await screen.findByText("✗ The server had a problem (error 502). Try again in a minute.")).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });
  it("Restore with no backup says there's nothing to restore", async () => {
    await saveData(ON, SESSION.userId);
    pull.mockResolvedValue(NO_COPY);
    show();
    fireEvent.click(await screen.findByRole("button", { name: /Restore from database/ }));
    expect(await screen.findByText(NOTHING_TO_RESTORE)).toBeTruthy();
  });
});

describe("F1: the switch's failed-upload line points to Merge", () => {
  it("turning backup on when the backup has moved on: E in the line", async () => {
    await saveData(OFF, SESSION.userId);
    choose.mockResolvedValue({ data: ON, result: { ok: false, conflict: true, error: E } });
    show();
    fireEvent.click(await screen.findByRole("switch", { name: "Automatic backup to ESSA's server" }));
    expect(await screen.findByText("Backup is on, but the first upload failed: " + E + " It will retry after your next change.")).toBeTruthy();
  });
});
