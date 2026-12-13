// App plan item 1 (owner, 2026-12-12): the phone app's pages call this server directly, from the app's own origin
// (https://localhost on Android, capacitor://localhost on iPhone). APP_ORIGINS lists the extra origins allowed,
// comma-separated. Unset, nothing changes: only CLIENT_ORIGIN (the website) is allowed, as before. A wildcard or
// anything that isn't a bare https:// or capacitor:// origin is ignored, so a typo can't open the server to every site.
import { describe, it, expect, afterEach } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { allowedOrigins } from "../src/lib/allowedOrigins";

const saved = { client: process.env.CLIENT_ORIGIN, app: process.env.APP_ORIGINS };
afterEach(() => {
  for (const [k, v] of [["CLIENT_ORIGIN", saved.client], ["APP_ORIGINS", saved.app]] as const) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

const allowOrigin = async (origin: string) =>
  (await request(createApp()).get("/api/health").set("Origin", origin)).headers["access-control-allow-origin"];

describe("which origins may call the server", () => {
  it("unset APP_ORIGINS: the website only, as before", async () => {
    process.env.CLIENT_ORIGIN = "https://essa.example.test";
    delete process.env.APP_ORIGINS;
    expect(await allowOrigin("https://essa.example.test")).toBe("https://essa.example.test");
    expect(await allowOrigin("https://localhost")).toBe("https://essa.example.test"); // the old single-origin answer, unchanged
  });

  it("APP_ORIGINS adds the app's origins, and nothing else", async () => {
    process.env.CLIENT_ORIGIN = "https://essa.example.test";
    process.env.APP_ORIGINS = "https://localhost, capacitor://localhost";
    expect(await allowOrigin("https://essa.example.test")).toBe("https://essa.example.test");
    expect(await allowOrigin("https://localhost")).toBe("https://localhost");
    expect(await allowOrigin("capacitor://localhost")).toBe("capacitor://localhost");
    expect(await allowOrigin("https://elsewhere.example.test")).toBeUndefined();
  });

  it("the app's preflight is answered, with Authorization allowed", async () => {
    process.env.APP_ORIGINS = "https://localhost";
    const res = await request(createApp()).options("/api/sync/pull")
      .set("Origin", "https://localhost")
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "content-type,authorization");
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("https://localhost");
    expect(String(res.headers["access-control-allow-headers"]).toLowerCase()).toContain("authorization");
  });

  it("ignores a wildcard, plain http, and anything that isn't a bare origin", () => {
    process.env.CLIENT_ORIGIN = "https://essa.example.test";
    process.env.APP_ORIGINS = "*, https://localhost/path, null, http://localhost, ,https://localhost";
    expect(allowedOrigins()).toEqual(["https://essa.example.test", "https://localhost"]);
  });

  it("without CLIENT_ORIGIN the website default stays the local one", () => {
    delete process.env.CLIENT_ORIGIN;
    delete process.env.APP_ORIGINS;
    expect(allowedOrigins()).toEqual(["http://localhost:3000"]);
  });
});
