// docs/plans/email-code.md: a code emailed to an address, and the ticket the right code is answered with. The sender is a
// fake one: no test sends an email.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { createEmailCheck, ticketHolds, PER_ADDRESS, PER_CLIENT, PER_DAY, TRIES } from "../src/lib/emailCheck";
import type { CodeSender, SendResult } from "../src/lib/emailSender";
import { store } from "./support/fakePrisma";
import { hash } from "./support/http";

const A = "new-person@example.com", B = "someone-else@example.com";
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const keyBefore = process.env.LOG_EMAIL_KEY;
let clock: number;
let mails: { to: string; code: string; language?: string }[];
let outcome: SendResult;
let ready: boolean;
let app: ReturnType<typeof createApp>;
let lines: string[];

const sender: CodeSender = { ready: () => ready, send: async (to, code, language) => { mails.push({ to, code, ...(language ? { language } : {}) }); return outcome; } };
/** A new app over the same database: a restart. */
const restart = () => { app = createApp(); app.locals.emailCheck = createEmailCheck(sender); };
const later = (ms: number) => { clock += ms; vi.setSystemTime(clock); };

beforeEach(() => {
  process.env.LOG_EMAIL_KEY = "k".repeat(40);
  vi.useFakeTimers({ toFake: ["Date"] });
  clock = Date.parse("2027-01-04T10:00:00.000Z"); vi.setSystemTime(clock);
  mails = []; outcome = "sent"; ready = true; lines = [];
  for (const out of [process.stdout, process.stderr]) vi.spyOn(out, "write").mockImplementation((t) => { lines.push(String(t)); return true; });
  restart();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  if (keyBefore === undefined) delete process.env.LOG_EMAIL_KEY; else process.env.LOG_EMAIL_KEY = keyBefore;
});

let nextClient = 1;
/** Each request from its own address unless one is given: the route's own request limit isn't what's tested here. */
const from = (ip?: string) => ip ?? `203.0.113.${(nextClient = (nextClient % 250) + 1)}`;
const ask = (email = A, ip?: string) => request(app).post("/api/auth/email-code").set("X-Forwarded-For", from(ip)).send({ email });
const confirm = (code: string, email = A) => request(app).post("/api/auth/email-confirm").set("X-Forwarded-For", from()).send({ email, code });
const wrongFor = (code: string) => (code === "000000" ? "000001" : "000000");
const lastCode = () => mails[mails.length - 1].code;

describe("asking for a code", () => {
  it("sends six digits to the address, and says nothing else", async () => {
    const res = await ask("  New-Person@Example.com ");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(mails).toHaveLength(1);
    expect(mails[0].to).toBe(A);
    expect(mails[0].code).toMatch(/^\d{6}$/);
  });

  it("passes on French or Arabic, and sends in English for anything else", async () => {
    for (const language of ["fr", "ar", "en", "de", "", 7, null, undefined]) {
      later(25 * 60 * MIN);
      const res = await request(app).post("/api/auth/email-code").set("X-Forwarded-For", from()).send({ email: A, language });
      expect(res.body).toEqual({ ok: true });
    }
    expect(mails.map((m) => m.language)).toEqual(["fr", "ar", ...Array(6).fill(undefined)]);
  });

  it("answers the same for an address that already has a backup", async () => {
    store.seedUserSync({ email: A, authTokenHash: hash("t") });
    expect((await ask(A)).body).toEqual((await ask(B)).body);
  });

  it("asked again, the same code goes again, so whichever email arrives works", async () => {
    await ask();
    later(2 * MIN);
    await ask();
    expect(mails[1].code).toBe(mails[0].code);
  });

  it("a code that ran out is replaced by a new one", async () => {
    const codes = new Set<string>();
    for (let i = 0; i < 4; i++) { await ask(); codes.add(lastCode()); later(16 * MIN); }
    expect(codes.size).toBeGreaterThan(1);
  });

  it("two addresses get codes of their own: one's doesn't confirm the other", async () => {
    await ask(A); const a = lastCode();
    await ask(B); const b = lastCode();
    if (a !== b) expect((await confirm(a, B)).body.code).toBe("wrong_code");
    expect((await confirm(b, B)).body.ok).toBe(true);
  });

  it("something that isn't an address is refused, and nothing is sent", async () => {
    expect((await ask("not an address")).status).toBe(422);
    expect(mails).toEqual([]);
  });
});

describe("nobody's inbox is flooded and the day's emails aren't used up", () => {
  it("a second code within a minute waits", async () => {
    await ask();
    later(20_000);
    const res = await ask();
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ code: "wait", retryAfterSeconds: 40 });
    expect(res.headers["retry-after"]).toBe("40");
    expect(mails).toHaveLength(1);
  });

  it(`one address gets ${PER_ADDRESS} in 24 hours, whoever asks and after a restart`, async () => {
    for (let i = 0; i < PER_ADDRESS; i++) { expect((await ask()).status).toBe(200); later(5 * MIN); }
    restart();
    expect((await ask()).body.code).toBe("wait");
    expect(mails).toHaveLength(PER_ADDRESS);
    later(DAY);
    expect((await ask()).status).toBe(200);
  });

  it(`one client gets ${PER_CLIENT} in 24 hours, and others still can`, async () => {
    const check = createEmailCheck(sender); // the route's own 30 requests aside
    for (let i = 0; i < PER_CLIENT; i++) expect(await check.ask(`p${i}@example.com`, "198.51.100.7")).toEqual({ kind: "sent" });
    expect((await check.ask("one-more@example.com", "198.51.100.7")).kind).toBe("wait");
    expect(await check.ask("one-more@example.com", "192.0.2.4")).toEqual({ kind: "sent" });
  });

  it(`${PER_DAY} go out in 24 hours in all; then it says so, and the refused address loses none of its own`, async () => {
    const check = createEmailCheck(sender);
    for (let i = 0; i < PER_DAY; i++) expect((await check.ask(`p${i}@example.com`, `c${i}`)).kind).toBe("sent");
    expect(await check.ask(A, "c-new")).toEqual({ kind: "full" });
    expect(mails).toHaveLength(PER_DAY);
    expect((await ask()).status).toBe(503);
    later(DAY);
    for (let i = 0; i < PER_ADDRESS; i++) { expect((await check.ask(A, "c-new")).kind).toBe("sent"); later(2 * MIN); }
  });

  it("two asked at the same moment for one address send one", async () => {
    const check = createEmailCheck(sender);
    const both = await Promise.all([check.ask(A, "c1"), check.ask(A, "c2")]);
    expect(both.map((r) => r.kind).sort()).toEqual(["sent", "wait"]);
    expect(mails).toHaveLength(1);
  });
});

describe("the code", () => {
  it("the right one is answered with a ticket for that address, good for a year", async () => {
    await ask();
    const res = await confirm(lastCode());
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    const { ticket } = res.body;
    expect(ticketHolds(ticket, A)).toBe(true);
    expect(ticketHolds(ticket, B)).toBe(false);
    later(364 * DAY);
    expect(ticketHolds(ticket, A)).toBe(true);
    later(2 * DAY);
    expect(ticketHolds(ticket, A)).toBe(false);
  });

  it("works again within its time, for an answer that was lost", async () => {
    await ask();
    expect((await confirm(lastCode())).body.ok).toBe(true);
    expect((await confirm(lastCode())).body.ok).toBe(true);
  });

  it("still works after a restart", async () => {
    await ask();
    restart();
    expect((await confirm(lastCode())).body.ok).toBe(true);
  });

  it(`a wrong one says how many tries are left; after ${TRIES}, the right one no longer works, and a new one does`, async () => {
    await ask();
    const code = lastCode();
    for (let left = TRIES - 1; left >= 0; left--) {
      const res = await confirm(wrongFor(code));
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: "wrong_code", triesLeft: left });
    }
    expect((await confirm(code)).body.code).toBe("expired");
    later(2 * MIN);
    await ask();
    expect((await confirm(lastCode())).body.ok).toBe(true);
  });

  it("tries sent together are each counted", async () => {
    await ask();
    const wrong = wrongFor(lastCode());
    await Promise.all(Array.from({ length: TRIES }, () => confirm(wrong)));
    expect((await confirm(lastCode())).body.code).toBe("expired");
  });

  it("asking again gives no more tries on the same code", async () => {
    await ask();
    await confirm(wrongFor(lastCode()));
    await confirm(wrongFor(lastCode()));
    later(2 * MIN);
    await ask();
    expect((await confirm(wrongFor(lastCode()))).body.triesLeft).toBe(TRIES - 3);
  });

  it("runs out after 15 minutes", async () => {
    await ask();
    later(15 * MIN + 1000);
    expect((await confirm(lastCode())).body.code).toBe("expired");
  });

  it("with none asked for, there is nothing to confirm", async () => {
    expect((await confirm("123456")).body.code).toBe("expired");
  });

  it("anything but six digits is refused without using a try", async () => {
    await ask();
    for (const bad of ["12345", "1234567", "12a456", ""]) expect((await confirm(bad)).status).toBe(422);
    expect((await confirm(wrongFor(lastCode()))).body.triesLeft).toBe(TRIES - 1);
  });
});

describe("a ticket can't be made up", () => {
  it.each(["", "v1", "v1..", "v1.1798999999.AAAA", "v2.1.a", "v1.1.a.b", "v1.x.y"])("%j is no ticket", (t) => {
    expect(ticketHolds(t, A)).toBe(false);
  });
  it("one with its time changed, or made under another key, isn't either", async () => {
    await ask();
    const { ticket } = (await confirm(lastCode())).body;
    const [v, issued, sig] = ticket.split(".");
    expect(ticketHolds(`${v}.${Number(issued) + 5}.${sig}`, A)).toBe(false);
    process.env.LOG_EMAIL_KEY = "z".repeat(40);
    expect(ticketHolds(ticket, A)).toBe(false);
    delete process.env.LOG_EMAIL_KEY;
    expect(ticketHolds(ticket, A)).toBe(false);
  });
});

describe("the service is down or out of emails", () => {
  it.each(["failed", "full"] as const)("%s: said as it is, and the try doesn't count against anyone", async (how) => {
    outcome = how;
    for (let i = 0; i < PER_ADDRESS + 2; i++) {
      const res = await ask();
      expect(res.status).toBe(503);
      expect(res.body.code).toBe(how);
    }
    outcome = "sent";
    expect((await ask()).status).toBe(200);
  });

  it("no answer in time counts as sent, because it may have gone, and the code works", async () => {
    outcome = "unsure";
    expect((await ask()).body).toEqual({ ok: true });
    expect((await confirm(lastCode())).body.ok).toBe(true);
    expect((await ask()).status).toBe(429);
  });
});

describe("off until everything it needs is there", () => {
  const isOn = async () => (await request(app).get("/api/auth/email-code").set("X-Forwarded-For", from())).body;
  const off = async () => {
    expect(await isOn()).toEqual({ on: false });
    expect((await ask()).body).toEqual({ ok: false, code: "off" });
    expect((await confirm("123456")).body).toEqual({ ok: false, code: "off" });
    expect(mails).toEqual([]);
  };

  it("on, with all of it", async () => { expect(await isOn()).toEqual({ on: true }); });
  it("without the sender's settings", async () => { ready = false; await off(); });
  it("without LOG_EMAIL_KEY", async () => { delete process.env.LOG_EMAIL_KEY; await off(); });
  it("without its table; and on within a minute of the table being made, with no restart", async () => {
    store.emailCheckFails = Object.assign(new Error("The table `public.email_check` does not exist"), { code: "P2021" });
    await off();
    store.emailCheckFails = null;
    later(61_000);
    expect(await isOn()).toEqual({ on: true });
  });
});

describe("what is written down", () => {
  it("no line holds a code, an address or a ticket", async () => {
    await ask();
    const code = lastCode();
    await confirm(wrongFor(code));
    const { ticket } = (await confirm(code)).body;
    await ask();
    const said = lines.join("");
    expect(said).toContain("email_code_asked");
    expect(said).toContain("email_confirmed");
    for (const secret of [code, wrongFor(code), ticket, A]) expect(said).not.toContain(secret);
  });

  it("the table holds no address, no client address and no code", async () => {
    await ask(A, "198.51.100.23");
    const rows = JSON.stringify([...store.emailCheck.values()]);
    expect(store.emailCheck.size).toBe(3);
    for (const secret of [A, "198.51.100.23", lastCode()]) expect(rows).not.toContain(secret);
  });

  it("nothing is written to anyone's backup row", async () => {
    await ask();
    await confirm(lastCode());
    expect(store.writes).toEqual([]);
    expect(store.userSync.size).toBe(0);
  });

  it("rows go two days after their last use, and one that says an address is confirmed stays", async () => {
    await ask(A, "198.51.100.23");
    store.emailCheck.set("confirmed", { ...[...store.emailCheck.values()][0], key: "confirmed", confirmedAt: new Date(clock) });
    later(2 * DAY + MIN);
    restart();
    await ask(B, "192.0.2.9");
    expect(store.emailCheck.has("confirmed")).toBe(true);
    expect(store.emailCheck.size).toBe(4);
  });
});
