// docs/plans/email-code.md: the app's own code against the real server. A new backup needs a confirmed address; nothing
// else does, so nobody with a backup is kept out. The sender is a fake one: no test sends an email.
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { startPhones, Phone, must } from "./support/phone";
import { store } from "./support/fakePrisma";
import { hash, storedData, api } from "./support/http";
import { signUp, getSession, changePassword, deleteAccount } from "../../client/lib/auth";
import { loadData, DEFAULT_DATA } from "../../client/lib/localData";
import { applyBackupChoice, pushToServer, pullFromServer, checkEmailExists } from "../../client/lib/syncService";
import { emailCodesOn, sendEmailCode, checkEmailCode, keepEmailTicket, emailConfirmedHere } from "../../client/lib/emailCode";
import { OUTDATED_BUILD_SENTENCE } from "../src/lib/clientVersion";
import { gmailScriptSender } from "../src/lib/emailSender";

const A = "new-person@example.com", OLD = "had-a-backup@example.com";
const PW = "correct horse battery", PW2 = "a much newer password";
const keyBefore = process.env.LOG_EMAIL_KEY;
let server: { stop: () => Promise<void> };
let mails: { to: string; code: string }[];

beforeAll(async () => { server = await startPhones(); });
afterAll(async () => { await server.stop(); });
beforeEach(() => {
  process.env.LOG_EMAIL_KEY = "k".repeat(40);
  mails = [];
  vi.spyOn(gmailScriptSender, "ready").mockReturnValue(true);
  vi.spyOn(gmailScriptSender, "send").mockImplementation(async (to, code) => { mails.push({ to, code }); return "sent"; });
});
afterEach(() => {
  vi.restoreAllMocks();
  if (keyBefore === undefined) delete process.env.LOG_EMAIL_KEY; else process.env.LOG_EMAIL_KEY = keyBefore;
});
const off = () => { vi.spyOn(gmailScriptSender, "ready").mockReturnValue(false); };

/** Signs up on this phone. Returns the recovery code. */
async function signsUp(phone: Phone): Promise<string> {
  phone.use();
  const reg = must(await signUp(phone.email, "Name", PW));
  must(await phone.signIn(PW));
  return reg.recoveryCode;
}
async function turnsBackupOn(phone: Phone) {
  phone.use();
  const data = { ...(await loadData(getSession()!.userId)), income: 1234 };
  return (await applyBackupChoice(phone.email, data, "on")).result!;
}
async function confirms(phone: Phone) {
  phone.use();
  expect(await sendEmailCode(phone.email)).toEqual({ kind: "sent" });
  const r = await checkEmailCode(phone.email, mails[mails.length - 1].code);
  if (r.kind !== "right") throw new Error("not confirmed: " + r.kind);
  keepEmailTicket(getSession()!.userId, phone.email, r.ticket);
}

describe("a new backup", () => {
  it("doesn't start for an address nobody confirmed, and nothing of it reaches the server", async () => {
    const phone = new Phone(A);
    await signsUp(phone);
    expect(await emailCodesOn()).toBe(true);
    const r = await turnsBackupOn(phone);
    expect(r).toMatchObject({ ok: false, emailNotConfirmed: true });
    expect(store.userSync.size).toBe(0);
    expect(store.writes).toEqual([]);
  });

  it("starts once the emailed code is typed, and later uploads need nothing more", async () => {
    const phone = new Phone(A);
    await signsUp(phone);
    await confirms(phone);
    expect((await turnsBackupOn(phone)).ok).toBe(true);
    must(await phone.change(2000));
    expect(store.userSync.has(A)).toBe(true);
    expect(mails).toHaveLength(1);
  });

  it("a ticket for another address, or a made-up one, doesn't start it", async () => {
    const other = new Phone("someone-else@example.com");
    await signsUp(other);
    await confirms(other);
    const ticket = JSON.parse(other.local.getItem(`essa_email_ok_${getSession()!.userId}`)!).ticket;
    const phone = new Phone(A);
    await signsUp(phone);
    for (const t of [ticket, "v1.1798700000.made-up", "x".repeat(300)]) {
      keepEmailTicket(getSession()!.userId, A, t);
      expect(await turnsBackupOn(phone)).toMatchObject({ emailNotConfirmed: true });
    }
    expect(store.userSync.size).toBe(0);
  });

  it("a stranger without the code can't take the address; its owner then can", async () => {
    const stranger = new Phone(A);
    await signsUp(stranger);
    expect((await turnsBackupOn(stranger)).ok).toBe(false);
    const owner = new Phone(A);
    await signsUp(owner);
    await confirms(owner);
    expect((await turnsBackupOn(owner)).ok).toBe(true);
    expect((await turnsBackupOn(stranger)).ok).toBe(false);
  });

  it("a confirmed address opens or replaces nothing that's already there", async () => {
    store.seedUserSync({ email: A, authTokenHash: hash("the first owner's"), dataJson: storedData() });
    const before = { ...store.userSync.get(A)! };
    const phone = new Phone(A);
    await signsUp(phone);
    await confirms(phone);
    expect(await turnsBackupOn(phone)).toMatchObject({ ok: false, credentialsRefused: true });
    expect(store.userSync.get(A)).toEqual(before);
  });

  it("deleted and turned on again, on the device that confirmed: no second code", async () => {
    const phone = new Phone(A);
    await signsUp(phone);
    await confirms(phone);
    must(await turnsBackupOn(phone));
    must((await applyBackupChoice(A, await loadData(getSession()!.userId), "off-delete")).result!);
    expect(store.userSync.size).toBe(0);
    expect((await turnsBackupOn(phone)).ok).toBe(true);
    expect(mails).toHaveLength(1);
  });

  it("without codes on this server, it starts as before", async () => {
    off();
    const phone = new Phone(A);
    await signsUp(phone);
    expect(await emailCodesOn()).toBe(false);
    expect((await turnsBackupOn(phone)).ok).toBe(true);
  });

  it("before the table is there, it starts as before", async () => {
    store.emailCheckFails = Object.assign(new Error("no table"), { code: "P2021" });
    const phone = new Phone(A);
    await signsUp(phone);
    expect((await turnsBackupOn(phone)).ok).toBe(true);
  });
});

describe("someone who had a backup before codes", () => {
  async function hadBackup(): Promise<{ phone: Phone; code: string }> {
    off();
    const phone = new Phone(OLD);
    const code = await signsUp(phone);
    must(await turnsBackupOn(phone));
    vi.spyOn(gmailScriptSender, "ready").mockReturnValue(true);
    return { phone, code };
  }

  it("goes on backing up, signing in elsewhere, changing and resetting the password, and deleting, with no code asked", async () => {
    const { phone, code } = await hadBackup();
    must(await phone.change(3000));
    const second = new Phone(OLD);
    must(await second.signIn(PW));
    expect(await second.income()).toBe(3000);
    must(await second.change(3100));
    phone.use();
    must(await changePassword(getSession()!.userId, PW, PW2));
    const third = new Phone(OLD);
    must(await third.recover(code, "yet another password"));
    expect(await third.income()).toBe(3100);
    must(await third.change(3200));
    expect(await deleteAccount(getSession()!.userId)).toMatchObject({ serverCleanupOk: true });
    expect(store.userSync.size).toBe(0);
    expect(mails).toEqual([]);
  });

  it("can confirm the address; the next upload tells the server, and the other devices stop offering it", async () => {
    const { phone } = await hadBackup();
    const second = new Phone(OLD);
    must(await second.signIn(PW));
    must(await pullFromServer(OLD));
    expect(emailConfirmedHere(OLD)).toBe(false);
    await confirms(phone);
    expect(emailConfirmedHere(OLD)).toBe(true);
    must(await phone.change(3000));
    second.use();
    must(await pullFromServer(OLD));
    expect(emailConfirmedHere(OLD)).toBe(true);
    expect(mails).toHaveLength(1);
  });

  it("a ticket sent with a wrong password says nothing about the account", async () => {
    await hadBackup();
    const stranger = new Phone(OLD);
    off();
    await signsUp(stranger);
    vi.spyOn(gmailScriptSender, "ready").mockReturnValue(true);
    await confirms(stranger);
    stranger.use();
    sessionStorage.setItem("essa_st_v1", "not the token");
    expect((await turnsBackupOn(stranger)).ok).toBe(false);
    expect([...store.emailCheck.values()].some((r) => r.confirmedAt)).toBe(false);
  });

  it("deleting the backup removes that too", async () => {
    const { phone } = await hadBackup();
    await confirms(phone);
    must(await phone.change(3000));
    expect([...store.emailCheck.values()].filter((r) => r.confirmedAt)).toHaveLength(1);
    phone.use();
    await deleteAccount(getSession()!.userId);
    expect([...store.emailCheck.values()].filter((r) => r.confirmedAt)).toHaveLength(0);
  });

  it("the table failing doesn't fail an upload or a read", async () => {
    const { phone } = await hadBackup();
    await confirms(phone);
    store.emailCheckFails = new Error("database trouble");
    must(await phone.change(3000));
    must(await pullFromServer(OLD));
  });

  it("and so does an app that hasn't been reloaded", async () => {
    const { phone } = await hadBackup();
    phone.network = (_path, body, answer) => { const { knowsEmailCode: _k, emailTicket: _t, ...old } = body; return answer(old); };
    must(await phone.change(3000));
    expect(mails).toEqual([]);
  });
});

describe("an app from before codes", () => {
  it("starting a new backup, is told to reload in the words it already has", async () => {
    const phone = new Phone(A);
    await signsUp(phone);
    phone.network = (_path, body, answer) => { const { knowsEmailCode: _k, ...old } = body; return answer(old); };
    expect(await turnsBackupOn(phone)).toEqual({ ok: false, outdatedBuild: true });
    const res = await api().post("/api/sync/push").send({ email: A, token: "t", data: { ...DEFAULT_DATA } });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ code: "client_outdated", reason: "build", error: OUTDATED_BUILD_SENTENCE });
    expect(store.userSync.size).toBe(0);
  });
});

it("the upload sent as the page goes away still makes no backup, and says there's none", async () => {
  const res = await api().post("/api/sync/push").send({ email: A, token: "t", existingOnly: true, data: { ...DEFAULT_DATA } });
  expect(res.body).toEqual({ ok: false, notFound: true });
});

it("a refused start uses nothing of the limit on new backups", async () => {
  const phone = new Phone(A);
  await signsUp(phone);
  phone.use();
  const data = { ...(await loadData(getSession()!.userId)), income: 1 };
  for (let i = 0; i < 4; i++) expect(await pushToServer(A, data)).toMatchObject({ emailNotConfirmed: true });
  expect(await checkEmailExists(A)).toBe(false);
});
