// App plan item 1 (owner, 2026-12-12): in the phone app an error report goes straight to ESSA's server, by fetch.
// Not by sendBeacon: a beacon to another origin with a JSON body is refused (it can't send the browser's
// permission check first), and the app's pages are on another origin from the server.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { reportError, resetForTests } from "./errorReport";

const saved = { target: process.env.NEXT_PUBLIC_ESSA_TARGET, base: process.env.NEXT_PUBLIC_ESSA_API_BASE };

describe("error reports in the app build", () => {
  const beacon = vi.fn(() => true);
  beforeEach(() => {
    resetForTests();
    process.env.NEXT_PUBLIC_ESSA_TARGET = "app";
    process.env.NEXT_PUBLIC_ESSA_API_BASE = "https://api.example.test";
    Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true });
  });
  afterEach(() => {
    Object.defineProperty(navigator, "sendBeacon", { value: undefined, configurable: true });
    for (const [k, v] of [["NEXT_PUBLIC_ESSA_TARGET", saved.target], ["NEXT_PUBLIC_ESSA_API_BASE", saved.base]] as const) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    vi.restoreAllMocks();
  });

  it("are sent by fetch to the server's own address, never by beacon", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
    reportError(new Error("boom"));
    expect(beacon).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toBe("https://api.example.test/api/client-errors");
  });
});
