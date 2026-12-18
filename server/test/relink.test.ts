// PRIORITY 6 -- RELINK. Security page:
//   "forgetting your password doesn't mean losing your data, as long as you
//    saved the code. With backup on, it works from any device, not just the
//    one you set it up on"
// Relink is how that works after a password reset: the new sync token is
// accepted only with proof of the PREVIOUS recovery token.
//
// DD-14 (deep dive, 18 Dec 2026; owner's ask "Add it to that task"): with
// nothing registered for an address, /relink used to register whoever asked
// and answer 200, whatever recovery code they typed. On an account that was
// never backed up, a wrong code then led the app to replace the person's data
// with an empty copy. Now it writes nothing and answers 404 { code: "no_copy" }:
// push is the one way a copy is first registered, under the copy limit (SEC-05).
//
// One current behaviour is pinned and cited, not endorsed:
//   * a row with a sync token but no recovery token is refused even with a
//     correct code -- 2.2.16, deferred by owner decision.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { store } from "./support/fakePrisma";
import { api, hash, storedData } from "./support/http";

const A = "relinker-a@example.com";
const relink = (body: Record<string, unknown>) => api().post("/api/sync/relink").send(body);

describe("a relink needs proof of the previous recovery code", () => {
  const seedLinked = () => store.seedUserSync({
    email: A, authTokenHash: hash("old-sync"), recoveryTokenHash: hash("old-recovery"), dataJson: storedData(),
  });

  it("without the old recovery token: refused, and the hashes are unchanged", async () => {
    seedLinked();
    const res = await relink({ email: A, token: "new-sync", recoveryToken: "new-recovery" });
    expect(res.status).toBe(401);
    expect(store.userSync.get(A)!.authTokenHash).toBe(hash("old-sync"));
    expect(store.writes).toEqual([]);
  });

  it("with a WRONG old recovery token: refused, unchanged", async () => {
    seedLinked();
    const res = await relink({ email: A, token: "new-sync", recoveryToken: "new-recovery", oldRecoveryToken: "guessed" });
    expect(res.status).toBe(401);
    expect(store.userSync.get(A)!.recoveryTokenHash).toBe(hash("old-recovery"));
    expect(store.writes).toEqual([]);
  });

  it("with the right old recovery token: both hashes move, and the data is untouched", async () => {
    seedLinked();
    const res = await relink({ email: A, token: "new-sync", recoveryToken: "new-recovery", oldRecoveryToken: "old-recovery" });
    expect(res.status).toBe(200);
    const row = store.userSync.get(A)!;
    expect(row.authTokenHash).toBe(hash("new-sync"));
    expect(row.recoveryTokenHash).toBe(hash("new-recovery"));
    expect(row.dataJson).toBe(storedData());
  });
});

describe("DD-14: nothing registered, so nothing to relink", () => {
  it("no copy, with an old recovery token: 404 no_copy, and no row is created", async () => {
    const res = await relink({ email: A, token: "new-sync", recoveryToken: "new-recovery", oldRecoveryToken: "any-code" });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("no_copy");
    expect(store.userSync.has(A)).toBe(false);
    expect(store.writes).toEqual([]);
  });

  it("no copy, without an old recovery token: the same, nothing created", async () => {
    const res = await relink({ email: A, token: "new-sync", recoveryToken: "new-recovery" });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("no_copy");
    expect(store.userSync.has(A)).toBe(false);
    expect(store.writes).toEqual([]);
  });

  it("a row with neither hash: 404 no_copy, and the row is left as it was", async () => {
    store.seedUserSync({ email: A, authTokenHash: null, recoveryTokenHash: null, dataJson: storedData() });
    const res = await relink({ email: A, token: "first", recoveryToken: "first-recovery", oldRecoveryToken: "any-code" });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("no_copy");
    const row = store.userSync.get(A)!;
    expect(row.authTokenHash).toBeNull();
    expect(row.recoveryTokenHash).toBeNull();
    expect(row.dataJson).toBe(storedData());
    expect(store.writes).toEqual([]);
  });
});

describe("DD-14: a no_copy answer claims nothing and guesses nothing", () => {
  let app: ReturnType<typeof createApp>;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2026-12-18T10:00:00.000Z"));
    app = createApp(); // the account and copy counts live on the app, as in production
  });
  afterEach(() => { vi.useRealTimers(); });
  const HOME = "203.0.113.5";
  const relinkFrom = (email: string) => request(app).post("/api/sync/relink").set("X-Forwarded-For", HOME)
    .send({ email, token: "t", recoveryToken: "r", oldRecoveryToken: "guess" });
  const pushFrom = (email: string) => request(app).post("/api/sync/push").set("X-Forwarded-For", HOME)
    .send({ email, token: `token-of-${email}`, data: { income: 1 } });

  it("many relinks to addresses with no copy create none, and use none of the copy limit", async () => {
    for (let i = 0; i < 10; i++) expect((await relinkFrom(`claim-${i}@example.com`)).status).toBe(404);
    expect([...store.userSync.keys()]).toEqual([]);
    expect((await pushFrom("new-1@example.com")).status).toBe(200);
    expect((await pushFrom("new-2@example.com")).status).toBe(200);
  });

  it("doesn't count toward the account's lock", async () => {
    for (let i = 0; i < 10; i++) expect((await relinkFrom(A)).status).toBe(404);
  });
});

describe("PINNED, cited, not endorsed", () => {

  it("CURRENT BEHAVIOUR (2.2.16, deferred): sync token but no recovery token -- refused even with a code", async () => {
    store.seedUserSync({ email: A, authTokenHash: hash("old-sync"), recoveryTokenHash: null });
    const res = await relink({ email: A, token: "new-sync", recoveryToken: "new-recovery", oldRecoveryToken: "any" });
    expect(res.status).toBe(401);
  });
});
