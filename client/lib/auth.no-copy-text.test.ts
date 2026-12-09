// TODO 153 (owner, 2026-12-09), D2: the no-copy text lost "Push first.". Sign-in on a device with no local account
// recognises "no copy" by that text's start (auth.ts, signInFromSync) to say "No account found…", so the real pull's
// text, through the real sync service, must still be recognised. auth.ts isn't changed.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { signIn } from "./auth";

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("no copy on the server, today's answer: \"No account found\"", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: false, notFound: true }), { status: 200 })));
  const r = await signIn("nobody@example.invalid", "password12345");
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toMatch(/^No account found with this email\./);
});

it("no copy on the server, an older server's 404: the same", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "No sync data found for this account." }), { status: 404 })));
  const r = await signIn("nobody@example.invalid", "password12345");
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toMatch(/^No account found with this email\./);
});
