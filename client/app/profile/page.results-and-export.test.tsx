// A11Y-03 and TEST-03 (blind-spot audit), on Profile.
//
// A11Y-03: nothing a screen reader hears said whether a backup, restore or
// import succeeded or failed. Profile's results now sit in polite live
// regions (role="status") that are on the page BEFORE a result arrives, so
// the result is announced when it appears. No wording changes.
//
// TEST-03: nothing tested that "Download my data" leaves out deleted
// transactions; removing the filter failed nothing. With PRIV-02's decided
// copy ("everything except transactions you've deleted"), that filter is a
// promise, so it's pinned here against the real page and the file it builds.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

const SESSION = { userId: "u1", email: "u1@example.com", name: "U One" };
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
vi.mock("../../lib/auth", () => ({
  getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn(), updateProfile: vi.fn(),
  deleteAccount: vi.fn(), ensureFirstUserIsAdmin: vi.fn(), regenerateRecoveryCode: vi.fn(),
}));
const push = vi.fn();
const merge = vi.fn();
vi.mock("../../lib/syncService", () => ({
  pushToServer: (...a: unknown[]) => push(...a), pullFromServer: vi.fn(), getLastSyncTime: () => null,
  confirmOverwriteIfNeeded: vi.fn(async () => true), mergeAndPush: (...a: unknown[]) => merge(...a), buildMergeNoticeText: () => ({ text: "" }),
  applyBackupChoice: vi.fn(),
}));
vi.mock("../../lib/analytics", () => ({ isAnalyticsOptedIn: () => false, setAnalyticsOptIn: vi.fn() }));

import ProfilePage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, saveData, type LocalFinancials, type StoredTransaction } from "../../lib/localData";
import { activateSessionKey } from "../../lib/crypto";

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  activateSessionKey(new Uint8Array(32).fill(7));
  push.mockReset(); merge.mockReset();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const tx = (id: string, extra: Partial<StoredTransaction> = {}): StoredTransaction => ({
  id, amount: 46.8, currency: "USD", bucket: "WANTS", category: "dining", description: id, date: "2026-09-20",
  updatedAt: "2026-09-20T12:00:00.000Z", ...extra,
} as StoredTransaction);

async function open(data: Partial<LocalFinancials> = {}) {
  await saveData({ ...DEFAULT_DATA, income: 3000, ...data } as LocalFinancials, "u1");
  render(<ThemeProvider><ProfilePage /></ThemeProvider>);
  await screen.findByRole("button", { name: /Download my data/ });
}
const inStatusRegion = (text: string | RegExp) => !!screen.getByText(text).closest('[role="status"]');

describe("A11Y-03: Profile's results are announced", () => {
  it("the live regions are there before any result arrives", async () => {
    await open();
    expect(screen.getAllByRole("status").length).toBeGreaterThanOrEqual(4);
  });

  it("an import that fails is announced", async () => {
    await open();
    const before = screen.getAllByRole("status").length;
    const input = document.querySelector('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [new File(["not json"], "x.json", { type: "application/json" })] } });
    expect(await screen.findByText("✗ That file isn't valid JSON.")).toBeTruthy();
    expect(inStatusRegion("✗ That file isn't valid JSON.")).toBe(true);
    expect(screen.getAllByRole("status").length).toBe(before); // the region was already there
  });

  // TODO 153: Push is gone; Merge's failure is announced the same way (with backup on, as Merge needs: F2).
  it("a merge that fails is announced", async () => {
    merge.mockResolvedValue({ ok: false, error: "Could not reach server. Is it running?" });
    await open({ syncChoice: { enabled: true, decidedAt: "2026-12-01T09:00:00.000Z" } });
    fireEvent.click(screen.getByRole("button", { name: /⇄ Merge/ }));
    const msg = await screen.findByText("✗ Could not reach server. Is it running?");
    expect(msg.closest('[role="status"]')).not.toBeNull();
  });
});

describe("TEST-03: the export leaves out deleted transactions", () => {
  it("only the active transaction is in the file", async () => {
    let blob: Blob | null = null;
    vi.spyOn(URL, "createObjectURL").mockImplementation((b) => { blob = b as Blob; return "blob:essa-test"; });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await open({
      transactions: [
        tx("t-active"),
        tx("t-deleted", { deletedAt: "2026-09-25T10:00:00.000Z" }),
        tx("t-purged", { deletedAt: "2026-08-01T10:00:00.000Z", purgedAt: "2026-09-01T10:00:00.000Z", description: "", amount: 0 }),
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: /Download my data/ }));
    await waitFor(() => expect(blob).not.toBeNull());
    const exported = JSON.parse(await blob!.text()) as LocalFinancials;
    expect(exported.transactions.map((t) => t.id)).toEqual(["t-active"]);
  });

  // Foreign cash, model 2 (session 18): the export spreads the whole account,
  // so the sheets' entries travel in it, and an exchange row keeps its euros.
  it("the file carries foreign cash: an exchange row's euros and the sheets' entries", async () => {
    let blob: Blob | null = null;
    vi.spyOn(URL, "createObjectURL").mockImplementation((b) => { blob = b as Blob; return "blob:essa-test"; });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const dinner = { id: "f1", kind: "spend" as const, code: "EUR", amount: 40, date: "2026-10-05", description: "Dinner", category: "dining", createdAt: "2026-10-05T20:00:00.000Z", updatedAt: "2026-10-05T20:00:00.000Z" };
    await open({ transactions: [tx("t-ex", { bucket: "WANTS", category: "travel", fx: { code: "EUR", amount: 460, kind: "exchange" } })], foreignEntries: [dinner] });
    fireEvent.click(screen.getByRole("button", { name: /Download my data/ }));
    await waitFor(() => expect(blob).not.toBeNull());
    const exported = JSON.parse(await blob!.text()) as LocalFinancials;
    expect(exported.transactions[0].fx).toEqual({ code: "EUR", amount: 460, kind: "exchange" });
    expect(exported.foreignEntries).toEqual([dinner]);
  });
});

// PRIV-02's second site (owner-approved wording, session 7): Profile no longer
// claims the file is everything; it says what the file leaves out, and the
// test above shows that is true.
describe("PRIV-02: Profile says what the export leaves out", () => {
  it("'Download your data. Transactions you've deleted aren't included.', and no claim of everything", async () => {
    await open();
    const section = screen.getByRole("heading", { name: "Your data" }).parentElement!;
    expect((section.textContent ?? "").replace(/\s+/g, " ")).toContain(
      "Download your data. Transactions you've deleted aren't included. Yours to keep, move elsewhere, or back up by hand.",
    );
    expect(document.body.textContent).not.toMatch(/Download everything/);
  });
});
