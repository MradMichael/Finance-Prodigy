// The backup lock and the person's own devices (deep dive, 18 Dec 2026; owner's pick "Recent sign-ins through").
// Six wrong credentials from anyone used to lock an account for everyone, the right password too, so a stranger who
// knew the address could keep the owner out with one wrong request per lock. Now an address that signed in to the
// account with the right credentials in the last 30 days gets through the account's lock, and is held only by its own
// wrong tries. Every other address meets the account's lock as before, so the guess limit stays.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { store } from "./support/fakePrisma";
import { hash, storedData, SENTINEL } from "./support/http";

const A = "owner-account@example.com";
const HOME = "203.0.113.5", STRANGER = "198.51.100.7", NEW_NETWORK = "192.0.2.44";
const MIN = 60_000, DAY = 24 * 60 * MIN;
let app: ReturnType<typeof createApp>;
let clock: number;
const at = (ms: number) => { clock += ms; vi.setSystemTime(clock); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  clock = Date.parse("2026-12-18T10:00:00.000Z"); vi.setSystemTime(clock);
  app = createApp();
  store.seedUserSync({ email: A, authTokenHash: hash("token-of-A"), recoveryTokenHash: hash("recovery-of-A"), dataJson: storedData() });
});
afterEach(() => { vi.useRealTimers(); });

const pull = (ip: string, token: string) =>
  request(app).post("/api/sync/pull").set("X-Forwarded-For", ip).set("Authorization", `Bearer ${token}`).send({ email: A });
const push = (ip: string, token: string) =>
  request(app).post("/api/sync/push").set("X-Forwarded-For", ip).send({ email: A, token, data: { income: 1 } });
const strangerGuesses = async (n: number) => { for (let i = 0; i < n; i++) expect((await pull(STRANGER, `guess-${i}`)).status).toBe(401); };

describe("an address that signed in lately gets through the account's lock", () => {
  it("a stranger's six wrong tries lock the account, but the owner's own address still pulls its data", async () => {
    expect((await pull(HOME, "token-of-A")).status).toBe(200);
    await strangerGuesses(6);
    const own = await pull(HOME, "token-of-A");
    expect(own.status).toBe(200);
    expect(own.text.includes(SENTINEL)).toBe(true);
  });

  it("the owner's own address can still back up during the lock", async () => {
    expect((await push(HOME, "token-of-A")).status).toBe(200);
    await strangerGuesses(6);
    expect((await push(HOME, "token-of-A")).status).toBe(200);
  });

  it("the stranger stays locked: refused before any comparison, the right token too", async () => {
    expect((await pull(HOME, "token-of-A")).status).toBe(200);
    await strangerGuesses(6);
    const res = await pull(STRANGER, "token-of-A");
    expect(res.status).toBe(429);
    expect(res.body.accountLocked).toBe(true);
    expect(res.text.includes(SENTINEL)).toBe(false);
  });

  it("an address that never signed in to this account meets the lock, as before", async () => {
    expect((await pull(HOME, "token-of-A")).status).toBe(200);
    await strangerGuesses(6);
    expect((await pull(NEW_NETWORK, "token-of-A")).status).toBe(429);
  });

  it("the owner signing in during the lock doesn't wipe the stranger's count", async () => {
    expect((await pull(HOME, "token-of-A")).status).toBe(200);
    await strangerGuesses(6);
    expect((await pull(HOME, "token-of-A")).status).toBe(200);
    at(MIN + 1000); // the first lock is over
    expect((await pull(STRANGER, "guess-7")).status).toBe(401); // the 7th failure: 2 minutes
    expect((await pull(STRANGER, "token-of-A")).headers["retry-after"]).toBe("120");
  });

  it("a known address's own wrong tries still lock it", async () => {
    expect((await pull(HOME, "token-of-A")).status).toBe(200);
    for (let i = 0; i < 6; i++) expect((await pull(HOME, `typo-${i}`)).status).toBe(401);
    expect((await pull(HOME, "token-of-A")).status).toBe(429);
  });

  it("an address is known for 30 days after its last good sign-in", async () => {
    expect((await pull(HOME, "token-of-A")).status).toBe(200);
    at(29 * DAY);
    await strangerGuesses(6);
    expect((await pull(HOME, "token-of-A")).status).toBe(200);
    at(31 * DAY);
    await strangerGuesses(6);
    expect((await pull(HOME, "token-of-A")).status).toBe(429);
  });

  it("an address known for one account isn't known for another", async () => {
    const B = "other-account@example.com";
    store.seedUserSync({ email: B, authTokenHash: hash("token-of-B"), dataJson: storedData() });
    expect((await pull(HOME, "token-of-A")).status).toBe(200);
    for (let i = 0; i < 6; i++) {
      expect((await request(app).post("/api/sync/pull").set("X-Forwarded-For", STRANGER).set("Authorization", `Bearer g-${i}`).send({ email: B })).status).toBe(401);
    }
    const res = await request(app).post("/api/sync/pull").set("X-Forwarded-For", HOME).set("Authorization", "Bearer token-of-B").send({ email: B });
    expect(res.status).toBe(429);
  });

  it("the known addresses aren't held as addresses or accounts", async () => {
    expect((await pull(HOME, "token-of-A")).status).toBe(200);
    await strangerGuesses(3);
    const held = JSON.stringify([...(app.locals.accountLimit as { keys(): Iterable<string> }).keys()]);
    for (const raw of [HOME, STRANGER, "@", "owner-account"]) expect(held.includes(raw)).toBe(false);
  });
});
