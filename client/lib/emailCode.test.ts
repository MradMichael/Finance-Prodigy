// docs/plans/email-code.md: what the app makes of each answer about a code, and the ticket it keeps.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

let session: { userId: string; email: string; name: string } | null = null;
vi.mock("./auth", () => ({ getSession: () => session }));

import { emailCodesOn, sendEmailCode, checkEmailCode, keepEmailTicket, emailTicketFor, noteEmailConfirmed, emailConfirmedHere } from "./emailCode";
import { EMAIL_CODE } from "./emailCodeMessages";
import { speak } from "./words";

const A = "new-person@example.com";
const realFetch = globalThis.fetch;
let asked: { path: string; init: RequestInit }[] = [];
const answers = (status: number, body: unknown) => {
  globalThis.fetch = (async (path: string, init: RequestInit) => {
    asked.push({ path, init });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
};
const noConnection = () => { globalThis.fetch = (async () => { throw new TypeError("Failed to fetch"); }) as unknown as typeof fetch; };
beforeEach(() => { asked = []; session = { userId: "u1", email: A, name: "N" }; localStorage.clear(); });
afterEach(() => { globalThis.fetch = realFetch; });

describe("whether the server asks for codes", () => {
  it.each([[{ on: true }, true], [{ on: false }, false], [{}, null], ["<html>", null]])("%j", async (body, says) => {
    answers(200, body);
    expect(await emailCodesOn()).toBe(says);
  });
  it("an older server, or none: not known", async () => {
    answers(404, "<html>Not found</html>");
    expect(await emailCodesOn()).toBe(null);
    noConnection();
    expect(await emailCodesOn()).toBe(null);
  });
});

describe("asking for a code", () => {
  it.each([
    ["sent", 200, { ok: true }, { kind: "sent" }],
    ["off", 200, { ok: false, code: "off" }, { kind: "off" }],
    ["a server from before codes", 404, "<html>Not found</html>", { kind: "off" }],
    ["too soon", 429, { code: "wait", retryAfterSeconds: 40 }, { kind: "wait", seconds: 40 }],
    ["too many requests of any kind", 429, { error: "Too many requests." }, { kind: "wait", seconds: 900 }],
    ["the service failed", 503, { code: "failed" }, { kind: "unavailable" }],
    ["the day's emails are used up", 503, { code: "full" }, { kind: "unavailable" }],
    ["the server had a problem", 500, { error: "x" }, { kind: "unreachable" }],
    ["the proxy had one", 502, "Bad gateway", { kind: "unreachable" }],
  ])("%s", async (_n, status, body, says) => {
    answers(status, body);
    expect(await sendEmailCode(A)).toEqual(says);
  });
  it("no connection: a code may not have gone", async () => {
    noConnection();
    expect(await sendEmailCode(A)).toEqual({ kind: "unreachable" });
  });
  it("the address and the code go in the body, never in the web address", async () => {
    answers(200, { ok: true });
    await sendEmailCode(A);
    await checkEmailCode(A, "123456");
    expect(asked.map((a) => a.path)).toEqual(["/api/auth/email-code", "/api/auth/email-confirm"]);
    expect(JSON.parse(String(asked[1].init.body))).toEqual({ email: A, code: "123456" });
  });
  it("says the language for French and Arabic alone, so the email is in it", async () => {
    answers(200, { ok: true });
    for (const language of ["en", "fr", "ar"] as const) { speak(language, {}); await sendEmailCode(A); }
    speak("en", {});
    expect(asked.map((a) => JSON.parse(String(a.init.body)))).toEqual([{ email: A }, { email: A, language: "fr" }, { email: A, language: "ar" }]);
  });
});

describe("checking one", () => {
  it.each([
    ["right", 200, { ok: true, ticket: "v1.1.x" }, { kind: "right", ticket: "v1.1.x" }],
    ["wrong", 400, { code: "wrong_code", triesLeft: 2 }, { kind: "wrong", triesLeft: 2 }],
    ["too old", 400, { code: "expired" }, { kind: "expired" }],
    ["off", 200, { ok: false, code: "off" }, { kind: "off" }],
    ["a yes with no ticket isn't one", 200, { ok: true }, { kind: "unreachable" }],
    ["too many requests", 429, {}, { kind: "wait", seconds: 900 }],
  ])("%s", async (_n, status, body, says) => {
    answers(status, body);
    expect(await checkEmailCode(A, "123456")).toEqual(says);
  });
});

describe("the ticket", () => {
  it("is kept for the account and its address", () => {
    keepEmailTicket("u1", " New-Person@Example.com ", "v1.1.x");
    expect(emailTicketFor(A)).toBe("v1.1.x");
    expect(emailTicketFor("someone-else@example.com")).toBe(undefined);
    session = { userId: "u2", email: A, name: "N" };
    expect(emailTicketFor(A)).toBe(undefined);
    session = null;
    expect(emailTicketFor(A)).toBe(undefined);
  });
  it("confirmed on another device: known here, without a ticket, and never over one that's here", () => {
    noteEmailConfirmed("u1", A);
    expect(emailConfirmedHere(A)).toBe(true);
    expect(emailTicketFor(A)).toBe(undefined);
    keepEmailTicket("u1", A, "v1.1.x");
    noteEmailConfirmed("u1", A);
    expect(emailTicketFor(A)).toBe("v1.1.x");
    expect(emailConfirmedHere("someone-else@example.com")).toBe(false);
  });
  it("a damaged one is no ticket", () => {
    localStorage.setItem("essa_email_ok_u1", "{");
    expect(emailTicketFor(A)).toBe(undefined);
  });
});

describe("the words", () => {
  it("say how long to wait in a person's terms", () => {
    expect(EMAIL_CODE.wait(1)).toContain("1 second,");
    expect(EMAIL_CODE.wait(40)).toContain("40 seconds");
    expect(EMAIL_CODE.wait(900)).toContain("15 minutes");
    expect(EMAIL_CODE.wait(20 * 3600)).toContain("until tomorrow");
  });
  it("count the tries left", () => {
    expect(EMAIL_CODE.wrong(2)).toContain("2 tries left");
    expect(EMAIL_CODE.wrong(1)).toContain("1 try left");
    expect(EMAIL_CODE.wrong(0)).toContain("no longer works");
  });
});
