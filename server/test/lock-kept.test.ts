// The wrong-password limit and the addresses that signed in lately outlive a restart (docs/plans/lock-kept.md). A new
// app over the same database is a restart. The limit itself is in account-limit.test.ts and
// account-lock-known-devices.test.ts, which run without the table, as a server without LOG_EMAIL_KEY does.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createHash } from "node:crypto";
import request from "supertest";
import { createApp } from "../src/app";
import { store } from "./support/fakePrisma";
import { hash, storedData } from "./support/http";

const A = "keeps-count@example.com", B = "someone-else@example.com";
const HOME = "203.0.113.5", STRANGER = "198.51.100.7", ELSEWHERE = "192.0.2.44";
const MIN = 60_000, DAY = 24 * 60 * MIN;
const keyBefore = process.env.LOG_EMAIL_KEY;
let app: ReturnType<typeof createApp>;
let clock: number;
const at = (ms: number) => { clock += ms; vi.setSystemTime(clock); };
const restart = () => { app = createApp(); };

beforeEach(() => {
  process.env.LOG_EMAIL_KEY = "k".repeat(40);
  vi.useFakeTimers({ toFake: ["Date"] });
  clock = Date.parse("2026-12-29T10:00:00.000Z"); vi.setSystemTime(clock);
  restart();
  for (const [email, token] of [[A, "right"], [B, "right-B"]]) store.seedUserSync({ email, authTokenHash: hash(token), dataJson: storedData() });
});
afterEach(() => {
  vi.useRealTimers();
  if (keyBefore === undefined) delete process.env.LOG_EMAIL_KEY; else process.env.LOG_EMAIL_KEY = keyBefore;
});

const pull = (ip: string, token: string, email = A) =>
  request(app).post("/api/sync/pull").set("X-Forwarded-For", ip).set("Authorization", `Bearer ${token}`).send({ email });
const wrong = async (n: number, ip = STRANGER, email = A) => { for (let i = 0; i < n; i++) expect((await pull(ip, `guess-${i}`, email)).status).toBe(401); };
const rows = () => [...store.signInGuard.values()];

describe("after a restart", () => {
  it("a lock goes on, for the time it had left", async () => {
    await wrong(6);
    at(20_000);
    restart();
    const res = await pull(ELSEWHERE, "right");
    expect(res.status).toBe(429);
    expect(res.headers["retry-after"]).toBe("40");
    at(41_000);
    expect((await pull(ELSEWHERE, "right")).status).toBe(200);
  });

  it("the count goes on: the sixth wrong try locks, and the next lock is longer", async () => {
    await wrong(5);
    restart();
    await wrong(1);
    expect((await pull(ELSEWHERE, "right")).status).toBe(429);
    at(MIN + 1000);
    restart();
    await wrong(1);
    expect((await pull(ELSEWHERE, "right")).headers["retry-after"]).toBe("120");
  });

  it("an address that signed in lately still gets through the account's lock; the others don't", async () => {
    expect((await pull(HOME, "right")).status).toBe(200);
    await wrong(6);
    restart();
    expect((await pull(HOME, "right")).status).toBe(200);
    expect((await pull(STRANGER, "right")).status).toBe(429);
    expect((await pull(ELSEWHERE, "right")).status).toBe(429);
  });

  it("a right password has cleared the count there too", async () => {
    await wrong(5);
    expect((await pull(ELSEWHERE, "right")).status).toBe(200);
    restart();
    await wrong(5, "198.51.100.8");
    expect((await pull("192.0.2.45", "right")).status).toBe(200);
  });

  it("a count is forgotten 24 hours after its last failure, and an address 30 days after its last sign-in", async () => {
    expect((await pull(HOME, "right")).status).toBe(200);
    await wrong(5);
    at(DAY + 1000);
    restart();
    await wrong(1);
    expect((await pull(ELSEWHERE, "right")).status).toBe(200);
    at(31 * DAY);
    restart();
    await wrong(6);
    expect((await pull(HOME, "right")).status).toBe(429);
  });
});

it("wrong tries sent together all count", async () => {
  await Promise.all(Array.from({ length: 6 }, (_, i) => pull(STRANGER, `together-${i}`)));
  restart();
  expect((await pull(ELSEWHERE, "right")).status).toBe(429);
});

it("uploads and downloads after the day's first write nothing more here", async () => {
  await pull(HOME, "right");
  const before = JSON.stringify(rows());
  at(60 * MIN);
  await pull(HOME, "right");
  expect(JSON.stringify(rows())).toBe(before);
  at(DAY);
  await pull(HOME, "right");
  expect(JSON.stringify(rows())).not.toBe(before);
});

describe("what the table holds", () => {
  it("no email, no address, and nothing that can be matched to one without the server's key", async () => {
    await pull(HOME, "right");
    await wrong(3);
    expect(rows().length).toBe(3); // the account, and its two addresses
    const held = JSON.stringify(rows());
    const plain = (s: string) => createHash("sha256").update(s).digest("hex");
    for (const raw of [HOME, STRANGER, "@", "keeps-count", plain(A), plain(HOME), plain("essa-account-limit:" + A)]) expect(held.includes(raw)).toBe(false);
  });

  it("nothing at all without a usable key: the limit goes on in memory", async () => {
    delete process.env.LOG_EMAIL_KEY;
    await wrong(6);
    expect((await pull(ELSEWHERE, "right")).status).toBe(429);
    expect(rows()).toEqual([]);
  });

  it("an account's rows go with its backup, and nobody else's", async () => {
    await pull(HOME, "right");
    await wrong(3);
    await wrong(1, STRANGER, B);
    const res = await request(app).delete("/api/sync").set("X-Forwarded-For", HOME).send({ email: A, token: "right" });
    expect(res.status).toBe(200);
    expect(rows().length).toBe(2); // B's
  });

  it("rows that no longer say anything are removed: tries after a day, addresses after 30", async () => {
    await pull(HOME, "right");
    await wrong(3);
    at(2 * DAY);
    restart();
    await pull(ELSEWHERE, "right-B", B);
    expect(rows().length).toBe(2); // HOME's, and B's new one
    at(31 * DAY);
    restart();
    await pull(ELSEWHERE, "right-B", B);
    expect(rows().length).toBe(1);
  });
});

describe("the table isn't there yet, or the database fails", () => {
  beforeEach(() => { store.signInGuardFails = Object.assign(new Error("The table `sign_in_guard` does not exist"), { code: "P2021" }); });

  it("signing in, backing up and the limit work as they do in memory", async () => {
    expect((await pull(HOME, "right")).status).toBe(200);
    expect((await request(app).post("/api/sync/push").send({ email: A, token: "right", data: { income: 1 } })).status).toBe(200);
    await wrong(6);
    expect((await pull(ELSEWHERE, "right")).status).toBe(429);
    expect((await pull(HOME, "right")).status).toBe(200);
  });

  it("it's logged once a minute, with no account named", async () => {
    const lines: string[] = [];
    const write = vi.spyOn(process.stdout, "write").mockImplementation((l) => { lines.push(String(l)); return true; });
    try { for (let i = 0; i < 3; i++) await pull(HOME, "right"); } finally { write.mockRestore(); }
    const said = lines.filter((l) => l.includes("sign_in_guard_unavailable")).map((l) => JSON.parse(l));
    expect(said).toEqual([{ ts: expect.any(String), level: "warn", event: "sign_in_guard_unavailable", code: "P2021" }]);
  });

  it("it's asked again after a minute, and kept from then on", async () => {
    await wrong(2);
    store.signInGuardFails = null;
    await wrong(1);
    expect(rows()).toEqual([]);
    at(MIN + 1000);
    await wrong(2);
    expect(rows().find((r) => !r.key.includes("."))?.failures).toBe(5);
  });
});
