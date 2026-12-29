// Accounts moving to the strong token (docs/plans/stronger-passwords.md): the app's own code against the real server.
// Nobody signs in again, whether the backup is readable or encrypted, and an older app beside a newer one loses nothing.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Phone, must, startPhones } from "./support/phone";
import { store } from "./support/fakePrisma";
import { hash } from "./support/http";
import { signUp } from "../../client/lib/auth";
import { initSyncToken, deriveRecoveryToken } from "../../client/lib/crypto";
import { saveData, DEFAULT_DATA, type LocalFinancials } from "../../client/lib/localData";

const EMAIL = "moves-up@example.com";
const PW = "correct horse battery";
const CODE = "K7QM-4XPZ-9RTL-2WJC";
const START: LocalFinancials = { ...DEFAULT_DATA, userName: "Maya", income: 3456.78, syncChoice: { enabled: true, decidedAt: "2026-12-25T10:00:00.000Z" } };

let phones: { stop: () => Promise<void> };
beforeAll(async () => { phones = await startPhones(); });
afterAll(() => phones.stop());

const kept = () => store.userSync.get(EMAIL)!;
const moved = () => kept().authTokenHash!.startsWith("v2:");
/** What an app from before the strong token sends. */
const asOldApp = (p: Phone) => { p.network = (_path, { strongToken: _none, ...body }, answer) => answer(body); };
const asNewApp = (p: Phone) => { p.network = null; };

/** An account from before: a readable backup, kept under the first token. */
async function readable(): Promise<Phone> {
  const phone = new Phone(EMAIL);
  phone.use();
  const first = await initSyncToken(PW, EMAIL);
  store.seedUserSync({ email: EMAIL, dataJson: JSON.stringify(START), authTokenHash: hash(first), recoveryTokenHash: hash(await deriveRecoveryToken(CODE, EMAIL)) });
  must(await phone.signIn(PW));
  expect(moved()).toBe(false); // a sign-in only reads
  return phone;
}
/** The same with an encrypted backup. */
async function encrypted(): Promise<{ phone: Phone; code: string }> {
  const phone = new Phone(EMAIL);
  asOldApp(phone);
  phone.use();
  const { recoveryCode: code } = must(await signUp(EMAIL, "Maya", PW));
  const { session } = must(await phone.signIn(PW));
  await saveData(START, session.userId);
  must(await phone.change(3456.78));
  expect(JSON.parse(kept().dataJson).format).toBe("essa-sealed-v2");
  expect(moved()).toBe(false);
  asNewApp(phone);
  return { phone, code };
}

describe("an account from before moves at its next upload", () => {
  it("with a readable backup: the password still opens it on a new phone", async () => {
    const phone = await readable();
    must(await phone.change(4000));
    expect(moved()).toBe(true);
    const next = new Phone(EMAIL);
    must(await next.signIn(PW));
    expect(await next.income()).toBe(4000);
  }, 30_000);

  it("with an encrypted backup: the password and the recovery code still open it on a new phone", async () => {
    const { phone, code } = await encrypted();
    must(await phone.change(4000));
    expect(moved()).toBe(true);
    const next = new Phone(EMAIL);
    must(await next.signIn(PW));
    expect(await next.income()).toBe(4000);
    const lost = new Phone(EMAIL);
    must(await lost.recover(code, "a brand new password"));
    expect(await lost.income()).toBe(4000);
    expect(moved()).toBe(true);
  }, 30_000);

  it("a wrong password is still refused, before and after", async () => {
    const phone = await readable();
    expect(await new Phone(EMAIL).signIn("not the password")).toMatchObject({ ok: false, error: "Incorrect password for this email." });
    must(await phone.change(4000));
    expect(await new Phone(EMAIL).signIn("not the password")).toMatchObject({ ok: false, error: "Incorrect password for this email." });
  }, 30_000);
});

describe("nobody signs in again", () => {
  it("another phone that's already open goes on backing up after this one moved the account", async () => {
    const phone = await readable();
    const other = new Phone(EMAIL);
    must(await other.signIn(PW));
    must(await phone.change(4000));
    must(await other.change(4001));
    must(await phone.change(4002));
    expect(await phone.income()).toBe(4002);
  }, 30_000);

  it("a phone opened by fingerprint, which brings back only the first token, does too", async () => {
    const phone = await readable();
    const other = new Phone(EMAIL);
    must(await other.signIn(PW));
    must(await phone.change(4000));
    expect(other.reopenWithFingerprint()).toBe(true);
    must(await other.change(4001));
  }, 30_000);
});

describe("an older app beside a newer one", () => {
  it("is told to reload once the account has moved, keeps its change, and sends it after the reload", async () => {
    const phone = await readable();
    const old = new Phone(EMAIL);
    asOldApp(old);
    must(await old.signIn(PW));
    must(await old.change(3999));
    must(await phone.change(4000));
    expect(moved()).toBe(true);
    expect(await old.change(4001)).toMatchObject({ ok: false, outdatedBuild: true });
    expect(await old.income()).toBe(4001);
    asNewApp(old);
    must(await old.change(4002));
    const next = new Phone(EMAIL);
    must(await next.signIn(PW));
    expect(await next.income()).toBe(4002);
  }, 30_000);

  it("a password reset in the older app still works, and the newer one moves the account again", async () => {
    const { phone, code } = await encrypted();
    must(await phone.change(4000));
    const old = new Phone(EMAIL);
    asOldApp(old);
    must(await old.recover(code, "a brand new password"));
    expect(moved()).toBe(false);
    const next = new Phone(EMAIL);
    must(await next.signIn("a brand new password"));
    must(await next.change(4001));
    expect(moved()).toBe(true);
  }, 30_000);
});
