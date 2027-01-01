// Home, when a new backup needs the address confirmed first (docs/plans/email-code.md): it asks at once, says so until it's
// done, and doesn't keep trying. The real sync code; the server is a stand-in.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, cleanup, within } from "@testing-library/react";
import type { LocalFinancials } from "../lib/localData";

const SESSION = { userId: "u1", email: "u1@example.com", name: "U One" };
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
vi.mock("../lib/auth", () => ({ getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn(), getRecoveryTokenForSync: vi.fn(async () => undefined) }));
let seed: LocalFinancials;
vi.mock("../lib/localData", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/localData")>();
  return { ...actual, loadData: vi.fn(async () => seed), saveData: vi.fn(async () => {}) };
});

import Home from "./page";
import { DEFAULT_DATA } from "../lib/localData";
import { EMAIL_CODE } from "../lib/emailCodeMessages";
import { RELEASES, SEEN_KEY } from "../lib/whatsNew";

const ON = { enabled: true, decidedAt: "2026-12-31T12:00:00.000Z" };
let sent: { url: string; body: Record<string, unknown> }[];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear(); sessionStorage.clear();
  localStorage.setItem(SEEN_KEY, RELEASES[0].id);
  localStorage.setItem("essa_auto_pull_done_u1", "1");
  sessionStorage.setItem("essa_st_v1", "tok");
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    sent.push({ url, body });
    const answer = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
    if (url === "/api/sync/pull") return answer({ ok: false, notFound: true });
    if (url === "/api/auth/check-email") return answer({ exists: false });
    if (url === "/api/auth/email-code") return answer({ ok: true });
    if (url === "/api/auth/email-confirm") return answer({ ok: true, ticket: "T" });
    if (url === "/api/sync/push" && body.emailTicket !== "T") return answer({ code: "email_not_confirmed", error: "x" }, 409);
    return answer({ ok: true, syncedAt: "2026-12-31T12:00:01.000Z" });
  }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const pushes = () => sent.filter((s) => s.url === "/api/sync/push").length;
const codes = () => sent.filter((s) => s.url === "/api/auth/email-code").length;
const dialog = () => screen.findByRole("dialog", { name: EMAIL_CODE.backupTitle });
async function open() {
  render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 10000 });
}
async function addWish(name: string) {
  fireEvent.click(screen.getByRole("button", { name: "Wishlist" }));
  fireEvent.change(document.getElementById("wish-name")!, { target: { value: name } });
  fireEvent.change(document.getElementById("wish-price")!, { target: { value: "22.15" } });
  fireEvent.click(screen.getByRole("button", { name: "+ Add to wishlist" }));
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
}
async function typesTheCode() {
  const box = await dialog();
  fireEvent.change(within(box).getByLabelText(EMAIL_CODE.label), { target: { value: "123456" } });
  await act(async () => { fireEvent.click(within(box).getByRole("button", { name: EMAIL_CODE.confirm })); });
}

it("turning backup on asks for the code, and the backup starts once it's right", { timeout: 20000 }, async () => {
  seed = { ...DEFAULT_DATA, income: 3000 } as LocalFinancials;
  await open();
  fireEvent.click(await screen.findByRole("button", { name: "Turn backup on" }));
  await typesTheCode();
  await waitFor(() => expect(pushes()).toBe(2));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: EMAIL_CODE.backupTitle })).toBeNull());
  expect(screen.queryByRole("button", { name: EMAIL_CODE.open })).toBeNull();
  expect(JSON.parse(localStorage.getItem("essa_email_ok_u1")!)).toEqual({ email: SESSION.email, ticket: "T" });
});

it("not now: said with a button, nothing is sent again by itself, and the button asks again", { timeout: 20000 }, async () => {
  seed = { ...DEFAULT_DATA, income: 3000 } as LocalFinancials;
  await open();
  fireEvent.click(await screen.findByRole("button", { name: "Turn backup on" }));
  // In the box: on payday, Home's rate card has a "Not now" too.
  fireEvent.click(within(await dialog()).getByRole("button", { name: EMAIL_CODE.notNow }));
  const again = await screen.findByRole("button", { name: EMAIL_CODE.open });
  await addWish("Amber stool");
  await act(async () => { await vi.advanceTimersByTimeAsync(20 * 60_000); });
  expect(pushes()).toBe(1);
  expect(codes()).toBe(1);
  expect(screen.queryByText(/ESSA will try again/)).toBeNull();
  fireEvent.click(again);
  await typesTheCode();
  await waitFor(() => expect(pushes()).toBe(2));
  expect(JSON.stringify(sent[sent.length - 1].body)).toContain("Amber stool");
});

it("backup on from before, and none on the server: a change says it, without opening the box by itself", { timeout: 20000 }, async () => {
  seed = { ...DEFAULT_DATA, income: 3000, syncChoice: ON } as LocalFinancials;
  await open();
  await addWish("Brass lamp");
  expect(await screen.findByRole("button", { name: EMAIL_CODE.open })).toBeTruthy();
  expect(screen.queryByRole("dialog", { name: EMAIL_CODE.backupTitle })).toBeNull();
  expect(codes()).toBe(0);
});
