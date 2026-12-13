// App plan item 1 (owner, 2026-12-12): what the app build's pages carry in <head>. The website gets its content
// policy as a response header (securityHeaders.js); a bundled page has no server to send one, so the app build
// puts the same policy in a <meta> tag, allowing calls to ESSA's server and nowhere else. The app needs no service
// worker: its files are inside the app already, and a new version arrives through the store.
import { describe, it, expect, afterEach } from "vitest";
import { createRequire } from "node:module";
import { join } from "node:path";
import { appHead } from "./appShell";

const req = createRequire(join(process.cwd(), "securityHeaders.js"));
const saved = { target: process.env.NEXT_PUBLIC_ESSA_TARGET, base: process.env.NEXT_PUBLIC_ESSA_API_BASE };
afterEach(() => {
  for (const [k, v] of [["NEXT_PUBLIC_ESSA_TARGET", saved.target], ["NEXT_PUBLIC_ESSA_API_BASE", saved.base]] as const) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

describe("the app build's page head", () => {
  it("the website build: no meta policy (the header carries it) and the service worker registers", () => {
    delete process.env.NEXT_PUBLIC_ESSA_TARGET;
    expect(appHead()).toEqual({ csp: null, registerServiceWorker: true });
  });

  it("the app build: a meta policy and no service worker", () => {
    process.env.NEXT_PUBLIC_ESSA_TARGET = "app";
    process.env.NEXT_PUBLIC_ESSA_API_BASE = "https://api.example.test";
    const head = appHead();
    expect(head.registerServiceWorker).toBe(false);
    expect(head.csp).toContain("connect-src 'self' https://api.example.test");
  });
});

describe("appPolicy (securityHeaders.js)", () => {
  const { appPolicy, POLICY } = req("./securityHeaders.js");

  it("matches the website's policy except where it calls and what a meta tag can't carry", () => {
    const p: string = appPolicy("https://api.example.test");
    const directives = (s: string) => new Map(s.split("; ").map((d) => [d.split(" ")[0], d.slice(d.indexOf(" ") + 1)]));
    const web = directives(POLICY), app = directives(p);
    for (const name of ["frame-ancestors", "report-uri", "report-to"]) expect(app.has(name), name).toBe(false);
    expect(app.get("connect-src")).toBe("'self' https://api.example.test");
    for (const [name, value] of web) {
      if (["frame-ancestors", "report-uri", "report-to", "connect-src"].includes(name)) continue;
      expect(app.get(name), name).toBe(value);
    }
  });

  it("refuses an address that isn't a bare https origin", () => {
    for (const bad of ["", "http://api.example.test", "https://api.example.test/x", "https://a.test; script-src *"]) {
      expect(() => appPolicy(bad), bad).toThrow();
    }
  });
});
