// Profile's backup switch when a new backup needs the address confirmed first (docs/plans/email-code.md).
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act, waitFor } from "@testing-library/react";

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
import { EMAIL_CODE } from "../../lib/emailCodeMessages";

let calls: string[];
let codeWorks: boolean;
beforeEach(async () => {
  localStorage.clear(); sessionStorage.clear();
  activateSessionKey(new Uint8Array(32).fill(7));
  sessionStorage.setItem("essa_st_v1", "tok");
  calls = []; codeWorks = true;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(url);
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    const answer = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
    if (url === "/api/sync/pull") return answer({ ok: false, notFound: true });
    if (url === "/api/auth/email-code") return answer(codeWorks ? { ok: true } : { ok: false, code: "off" });
    if (url === "/api/auth/email-confirm") return answer({ ok: true, ticket: "T" });
    if (url === "/api/sync/push" && body.emailTicket !== "T") return answer({ code: "email_not_confirmed", error: "x" }, 409);
    return answer({ ok: true, syncedAt: "2026-12-31T12:00:01.000Z" });
  }));
  await saveData({ ...DEFAULT_DATA, income: 3000, syncChoice: { enabled: false, decidedAt: "2026-12-01T12:00:00.000Z" } } as LocalFinancials, "u1");
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("a backup that exists, address not confirmed: Profile offers it, and sends no code by itself", async () => {
  await saveData({ ...DEFAULT_DATA, income: 3000, syncChoice: { enabled: true, decidedAt: "2026-12-01T12:00:00.000Z" } } as LocalFinancials, "u1");
  localStorage.setItem("essa_last_sync_u1", "2026-12-30T12:00:00.000Z");
  let sent = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/auth/email-code" && init?.method === "POST") sent++;
    return new Response(JSON.stringify({ ok: true, on: true }), { status: 200 });
  }));
  render(<ThemeProvider><ProfilePage /></ThemeProvider>);
  expect(await screen.findByText(EMAIL_CODE.notConfirmed)).toBeTruthy();
  expect(screen.getByRole("button", { name: EMAIL_CODE.open })).toBeTruthy();
  expect(sent).toBe(0);
});

const pushes = () => calls.filter((c) => c === "/api/sync/push").length;
async function turnOn() {
  render(<ThemeProvider><ProfilePage /></ThemeProvider>);
  fireEvent.click(await screen.findByRole("switch", { name: /automatic backup/i }));
}

it("asks for the code, then starts the backup", async () => {
  await turnOn();
  fireEvent.change(await screen.findByLabelText(EMAIL_CODE.label), { target: { value: "123456" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: EMAIL_CODE.confirm })); });
  expect(await screen.findByText(/Backup is on\. Your data has been copied to the server/)).toBeTruthy();
  expect(pushes()).toBe(2);
});

it("not now: says the backup hasn't started, not that it will retry", async () => {
  await turnOn();
  fireEvent.click(await screen.findByRole("button", { name: EMAIL_CODE.notNow }));
  expect(screen.getByText(EMAIL_CODE.backupWaits)).toBeTruthy();
  expect(screen.queryByText(/will retry after your next change/)).toBeNull();
  expect(pushes()).toBe(1);
});

it("a server that asks for a code but sends none doesn't go round in circles", async () => {
  codeWorks = false;
  await turnOn();
  await waitFor(() => expect(pushes()).toBe(2));
  await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
  expect(pushes()).toBe(2);
  expect(screen.queryByRole("dialog", { name: EMAIL_CODE.backupTitle })).toBeNull();
  expect(screen.getByText(EMAIL_CODE.backupWaits)).toBeTruthy();
});
