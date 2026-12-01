// TODO 142 (plan B, 1): the upload says when it timed out. A timeout and a refused connection both answered `unreachable`,
// and a sign-out retries once by itself after the first and not after the second. Everything that reads `unreachable` is as
// it was.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("./auth", () => ({ getRecoveryTokenForSync: vi.fn(async () => null), getSession: () => ({ userId: "u1", email: "u1@example.invalid" }) }));
vi.mock("./crypto", async (importOriginal) => ({ ...(await importOriginal<typeof import("./crypto")>()), getSyncToken: () => "token" }));

import { pushToServer, UNREACHABLE } from "./syncService";
import { DEFAULT_DATA, type LocalFinancials } from "./localData";

const data = { ...DEFAULT_DATA, income: 3000, transactions: [{ id: "t1" }] } as unknown as LocalFinancials;
const fetchMock = vi.fn();
beforeEach(() => { localStorage.clear(); fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("pushToServer", () => {
  it("no answer in its 15 seconds: timed out, and unreachable as before", async () => {
    fetchMock.mockImplementation((_u: string, o: { signal: AbortSignal }) => new Promise((_r, reject) => {
      o.signal.addEventListener("abort", () => reject(o.signal.reason));
    }));
    const signal = new AbortController();
    const spy = vi.spyOn(AbortSignal, "timeout").mockReturnValue(signal.signal);
    const p = pushToServer("u1@example.invalid", data);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(spy).toHaveBeenCalledWith(15_000);
    signal.abort(new DOMException("The operation timed out.", "TimeoutError"));
    expect(await p).toEqual({ ok: false, unreachable: true, timedOut: true, error: UNREACHABLE });
    spy.mockRestore();
  });

  it("a refused connection, or offline: unreachable, not timed out", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await pushToServer("u1@example.invalid", data)).toEqual({ ok: false, unreachable: true, error: UNREACHABLE });
  });

  it("aborted some other way: not timed out", async () => {
    fetchMock.mockRejectedValue(new DOMException("Aborted.", "AbortError"));
    expect(await pushToServer("u1@example.invalid", data)).toEqual({ ok: false, unreachable: true, error: UNREACHABLE });
  });

  it("a server that answers with an error: neither", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: "No." }), { status: 500 }));
    expect(await pushToServer("u1@example.invalid", data)).toEqual({ ok: false, error: "No." });
  });
});
