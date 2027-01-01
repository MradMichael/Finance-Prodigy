// Sending the owner's changed lines (publishWords.ts): the signed-in account's own proof goes with them, and every way it can
// fail says that nothing was published.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { mayPublish, publishWords } from "./publishWords";
import { strongTokenFor } from "./crypto";

const CHANGES = [{ language: "fr" as const, english: "Budget", line: "Mon budget" }];
const reply = (status: number) => vi.fn(async () => ({ ok: status === 200, status, json: async () => ({}) }));
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  localStorage.setItem("essa_session_v1", JSON.stringify({ userId: "u1", email: "u1@example.com", name: "U" }));
  sessionStorage.setItem("essa_st_v1", "the-token");
});
afterEach(() => { vi.unstubAllGlobals(); });

it("carries the account's proof, and the changes", async () => {
  const fetched = reply(200);
  vi.stubGlobal("fetch", fetched);
  expect([await mayPublish(), await publishWords(CHANGES)]).toEqual([true, null]);
  const sent = (fetched.mock.calls as unknown as [string, RequestInit][]).map(([url, init]) => [url, init.method, JSON.parse(String(init.body))]);
  const proof = { email: "u1@example.com", token: "the-token", strongToken: await strongTokenFor("u1@example.com", "the-token") };
  expect(sent).toEqual([["/api/words/owner", "POST", proof], ["/api/words/publish", "POST", { ...proof, changes: CHANGES }]]);
});

it("says what went wrong, and that nothing was published", async () => {
  for (const [status, words] of [[403, /Sign out and in again/], [422, /figure missing/], [429, /Wait a few minutes/], [500, /couldn't be reached/], [503, /couldn't be reached/]] as const) {
    vi.stubGlobal("fetch", reply(status));
    expect(await publishWords(CHANGES)).toMatch(words);
    expect(await mayPublish()).toBe(false);
  }
  vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
  expect([await mayPublish(), await publishWords(CHANGES)]).toEqual([false, expect.stringMatching(/couldn't be reached/)]);
  sessionStorage.clear();
  const fetched = reply(200);
  vi.stubGlobal("fetch", fetched);
  expect([await mayPublish(), await publishWords(CHANGES)]).toEqual([false, "Sign in again, then publish."]);
  expect(fetched).not.toHaveBeenCalled();
});
