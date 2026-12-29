// The password's second token (docs/plans/stronger-passwords.md). An app that knows it sends both; the server then keeps
// the strong one alone. An app that doesn't still works on an account that hasn't moved, and is told to reload on one that has.
import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { store } from "./support/fakePrisma";
import { hash, storedData, SENTINEL } from "./support/http";

const A = "stronger@example.com";
const FIRST = "first-token", STRONG = "strong-token";
const strongHash = (t: string) => "v2:" + hash(t);
let app: ReturnType<typeof createApp>;
beforeEach(() => { app = createApp(); });

const seed = (authTokenHash: string | null = hash(FIRST)) =>
  store.seedUserSync({ email: A, authTokenHash, recoveryTokenHash: hash("recovery"), dataJson: storedData() });
const push = (creds: Record<string, unknown>) => request(app).post("/api/sync/push").send({ email: A, data: { income: 1 }, ...creds });
const pull = (token: string, strongToken?: string) =>
  request(app).post("/api/sync/pull").set("Authorization", `Bearer ${token}`).send({ email: A, ...(strongToken ? { strongToken } : {}) });
const relink = (creds: Record<string, unknown>) =>
  request(app).post("/api/sync/relink").send({ email: A, recoveryToken: "recovery-2", oldRecoveryToken: "recovery", ...creds });
const del = (creds: Record<string, unknown>) => request(app).delete("/api/sync").send({ email: A, ...creds });
const kept = () => store.userSync.get(A)!.authTokenHash;

describe("an account moves to the strong token", () => {
  it("an upload that proves the first token and carries the strong one leaves only the strong one", async () => {
    seed();
    expect((await push({ token: FIRST, strongToken: STRONG })).status).toBe(200);
    expect(kept()).toBe(strongHash(STRONG));
  });

  it("a wrong first token can't bring a strong one in: refused, and nothing is written", async () => {
    seed();
    const res = await push({ token: "wrong", strongToken: STRONG });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("credentials_refused");
    expect(kept()).toBe(hash(FIRST));
    expect(store.writes).toEqual([]);
  });

  it("a first copy made with both keeps the strong one", async () => {
    expect((await push({ token: FIRST, strongToken: STRONG })).status).toBe(200);
    expect(kept()).toBe(strongHash(STRONG));
  });

  it("a password reset with both keeps the strong one", async () => {
    seed();
    expect((await relink({ token: "first-2", strongToken: "strong-2" })).status).toBe(200);
    expect(kept()).toBe(strongHash("strong-2"));
    expect((await pull("first-2", "strong-2")).status).toBe(200);
  });

  it("reading and deleting work before and after, and a read moves nothing", async () => {
    seed();
    expect((await pull(FIRST, STRONG)).status).toBe(200);
    expect(kept()).toBe(hash(FIRST));
    await push({ token: FIRST, strongToken: STRONG });
    const res = await pull(FIRST, STRONG);
    expect(res.status).toBe(200);
    expect((await del({ token: FIRST, strongToken: STRONG })).status).toBe(200);
    expect(store.userSync.has(A)).toBe(false);
  });
});

describe("once an account has moved", () => {
  beforeEach(() => { seed(strongHash(STRONG)); });

  it("the strong token decides: a wrong one is refused, and counts toward the lock", async () => {
    for (let i = 0; i < 6; i++) expect((await pull(FIRST, `guess-${i}`)).status).toBe(401);
    const locked = await pull(FIRST, STRONG);
    expect(locked.status).toBe(429);
    expect(locked.body.accountLocked).toBe(true);
  });

  it("an app that sends only the first token is told to reload: no data, nothing written, nothing counted", async () => {
    for (let i = 0; i < 8; i++) {
      const res = await pull(FIRST);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("client_outdated");
      expect(res.body.reason).toBe("build");
      expect(res.text.includes(SENTINEL)).toBe(false);
    }
    const pushed = await push({ token: FIRST });
    expect(pushed.status).toBe(409);
    expect(pushed.body.code).toBe("client_outdated");
    expect((await del({ token: FIRST })).status).toBe(409);
    expect(store.userSync.has(A)).toBe(true);
    expect(store.writes).toEqual([]);
    expect((await pull(FIRST, STRONG)).status).toBe(200); // not locked
  });

  it("an older app can still reset the password with the recovery code, and the next upload moves the account again", async () => {
    expect((await relink({ token: "first-2" })).status).toBe(200);
    expect(kept()).toBe(hash("first-2"));
    expect((await push({ token: "first-2", strongToken: "strong-2" })).status).toBe(200);
    expect(kept()).toBe(strongHash("strong-2"));
  });
});

describe("an app from before the strong token", () => {
  it("works as it did on an account that hasn't moved, and doesn't move it", async () => {
    seed();
    expect((await push({ token: FIRST })).status).toBe(200);
    expect((await pull(FIRST)).status).toBe(200);
    expect(kept()).toBe(hash(FIRST));
    expect((await del({ token: FIRST })).status).toBe(200);
  });
});
