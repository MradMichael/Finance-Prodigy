// The server's own check that it's the owner (docs/plans/arabic.md, part 3b), before anything about the wording is taken from
// anyone: the account OWNER_EMAIL names, with the password proof its backup asks for. The admin page's own check runs in the
// browser, where anyone can pass it.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { hashToKeep } from "../src/lib/syncCredentials";
import { store } from "./support/fakePrisma";
import { api, hash } from "./support/http";

const OWNER = "owner@example.com";
const OTHER = "someone@example.com";
let saved: string | undefined;
beforeEach(() => { saved = process.env.OWNER_EMAIL; process.env.OWNER_EMAIL = OWNER; });
afterEach(() => { if (saved === undefined) delete process.env.OWNER_EMAIL; else process.env.OWNER_EMAIL = saved; });

const seed = () => {
  store.seedUserSync({ email: OWNER, authTokenHash: hash("owner-token") });
  store.seedUserSync({ email: OTHER, authTokenHash: hash("other-token") });
};
const ask = (body: object, on = api()) => on.post("/api/words/owner").send(body);
const REFUSED = { code: "not_owner", error: "This account can't publish changes here." };

describe("whether it's the owner", () => {
  it("the account OWNER_EMAIL names, with its own proof, however its email is typed", async () => {
    seed();
    for (const email of [OWNER, " Owner@Example.com "]) {
      const res = await ask({ email, token: "owner-token" });
      expect([res.status, res.body]).toEqual([200, { ok: true }]);
    }
    expect(store.writes).toEqual([]);
  });

  it("everyone else is refused in the same words: another account, a wrong proof, no backup, and no owner named", async () => {
    seed();
    const answers = [await ask({ email: OTHER, token: "other-token" }), await ask({ email: OWNER, token: "other-token" }), await ask({ email: "nobody@example.com", token: "x" })];
    store.userSync.delete(OWNER);
    answers.push(await ask({ email: OWNER, token: "owner-token" }));
    store.seedUserSync({ email: OWNER, authTokenHash: null });
    answers.push(await ask({ email: OWNER, token: "owner-token" }));
    for (const named of [undefined, "", "not an email"]) {
      if (named === undefined) delete process.env.OWNER_EMAIL; else process.env.OWNER_EMAIL = named;
      store.seedUserSync({ email: OWNER, authTokenHash: hash("owner-token") });
      answers.push(await ask({ email: OWNER, token: "owner-token" }), await ask({ email: named || OWNER, token: "owner-token" }));
    }
    for (const res of answers.slice(0, 5)) expect([res.status, res.body]).toEqual([403, REFUSED]);
    for (const res of answers.slice(5)) expect(res.status).not.toBe(200);
    expect(store.writes).toEqual([]);
  });

  it("an account with the strong proof needs it", async () => {
    store.seedUserSync({ email: OWNER, authTokenHash: hashToKeep({ token: "owner-token", strongToken: "strong" }) });
    expect((await ask({ email: OWNER, token: "owner-token" })).body).toEqual(REFUSED);
    expect((await ask({ email: OWNER, token: "owner-token", strongToken: "wrong" })).body).toEqual(REFUSED);
    expect((await ask({ email: OWNER, token: "owner-token", strongToken: "strong" })).status).toBe(200);
  });

  it("guesses count toward the account's lock, and a locked account reads like any refusal", async () => {
    seed();
    const app = createApp();
    for (let i = 0; i < 6; i++) expect((await ask({ email: OWNER, token: `guess-${i}` }, request(app))).status).toBe(403);
    const locked = await ask({ email: OWNER, token: "owner-token" }, request(app));
    expect([locked.status, locked.body]).toEqual([403, REFUSED]);
    // The same count that its backup meets.
    expect((await request(app).post("/api/sync/pull").set("Authorization", "Bearer owner-token").send({ email: OWNER })).status).toBe(429);
  });

  it("a request with no proof is refused before anything is looked up", async () => {
    seed();
    expect((await ask({ email: OWNER })).status).toBe(422);
    expect((await ask({ token: "owner-token" })).status).toBe(422);
  });
});
