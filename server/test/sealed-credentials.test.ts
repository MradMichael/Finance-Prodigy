// The encrypted backup opens with the password and the recovery code the person holds now (owner, 25 Dec 2026: "Fix it
// now"; plan docs/plans/sealed-backup-keys.md). The app's own code (client/lib) against the real server app, on this
// suite's in-memory store. Each phone has its own storage; a lost phone is one that never sends anything again.
import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import { startServer, MemoryStorage } from "./support/twoDevices";
import { store } from "./support/fakePrisma";
import { hash } from "./support/http";
import { signUp, signIn, recoverAccount, regenerateRecoveryCode, updateDevicePassword, confirmRecoveryCodeSaved, getSession } from "../../client/lib/auth";
import { pushToServer, mergeAndPush, recordMergeStored } from "../../client/lib/syncService";
import { loadData, saveData, settingsEdited, DEFAULT_DATA, type LocalFinancials } from "../../client/lib/localData";
import { setBackupKdfIterationsForTests } from "../../client/lib/backupKey";

const EMAIL = "sealed-person@example.com";
const PW = "correct horse battery";
const NEW_PW = "a brand new password";
const START: LocalFinancials = { ...DEFAULT_DATA, userName: "Maya", income: 3456.78, syncChoice: { enabled: true, decidedAt: "2026-12-25T10:00:00.000Z" } };

/** One phone: its own two storages, put in place before each thing it does. */
class Phone {
  local = new MemoryStorage();
  session = new MemoryStorage();
  use() {
    const g = globalThis as Record<string, unknown>;
    g.localStorage = this.local;
    g.sessionStorage = this.session;
    g.confirm = () => true;
  }
  async signIn(password: string) { this.use(); return signIn(EMAIL, password); }
  async recover(code: string, password: string) { this.use(); return recoverAccount(EMAIL, code, password); }
  async newCode() { this.use(); return regenerateRecoveryCode(getSession()!.userId); }
  async savedTheCode() { this.use(); await confirmRecoveryCodeSaved(); }
  async newPasswordHere(password: string, previous: string) { this.use(); return updateDevicePassword(EMAIL, password, previous); }
  async income(): Promise<number> { this.use(); return (await loadData(getSession()!.userId)).income; }
  /** A change made here, then Home's upload: push, and merge when the server has moved on. */
  async change(income: number) {
    this.use();
    const id = getSession()!.userId;
    const before = await loadData(id);
    const data = { ...before, income, ...settingsEdited(before, ["income"]) };
    await saveData(data, id);
    const r = await pushToServer(EMAIL, data);
    if (r.ok || !r.conflict) return r;
    const m = await mergeAndPush(EMAIL, data);
    if (!m.ok) return m;
    await saveData(m.mergedData, id);
    await recordMergeStored(id, m);
    return { ok: true as const };
  }
  /** What this phone had stored, to put back: the app closed before it stored anything more. */
  snapshot() {
    const copy = (s: MemoryStorage) => { const c = new MemoryStorage(); for (let i = 0; i < s.length; i++) c.setItem(s.key(i)!, s.getItem(s.key(i)!)!); return c; };
    const local = copy(this.local);
    return () => { this.local = local; this.session = new MemoryStorage(); };
  }
}

const must = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  if (!r.ok) throw new Error("refused: " + (r as { error?: string }).error);
  return r as Extract<T, { ok: true }>;
};

/** A phone with an account whose copy on the server is encrypted. */
async function account(): Promise<{ phone: Phone; code: string }> {
  const phone = new Phone();
  phone.use();
  const { recoveryCode: code } = must(await signUp(EMAIL, "Maya", PW));
  const { session } = must(await phone.signIn(PW));
  await saveData(START, session.userId);
  must(await phone.change(3456.78));
  expect(stored().format).toBe("essa-sealed-v2");
  return { phone, code };
}
const stored = () => JSON.parse(store.userSync.get(EMAIL)!.dataJson);

/** A new phone gets the data back with the password. */
async function passwordOpens(password: string, income = 3456.78) {
  const phone = new Phone();
  must(await phone.signIn(password));
  expect(await phone.income()).toBe(income);
  return phone;
}
/** A new phone gets the data back with the recovery code (which sets a new password). */
async function codeOpens(code: string, income = 3456.78, password = "set with the code 1") {
  const phone = new Phone();
  must(await phone.recover(code, password));
  expect(await phone.income()).toBe(income);
  return phone;
}

/** Lets the server take each relink, and loses its answer on the way back, while `on`. */
let loseRelinkAnswers = false;
let server: { stop: () => Promise<void> };
let plainFetch: typeof fetch;
beforeAll(async () => {
  setBackupKdfIterationsForTests(1_000);
  server = await startServer();
  plainFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const res = await plainFetch(input, init);
    if (loseRelinkAnswers && String(input).endsWith("/api/sync/relink") && res.ok) throw new TypeError("Failed to fetch");
    return res;
  }) as typeof fetch;
});
beforeEach(() => { loseRelinkAnswers = false; });
afterEach(() => { loseRelinkAnswers = false; });
afterAll(async () => { globalThis.fetch = plainFetch; setBackupKdfIterationsForTests(null); await server.stop(); });

describe("the phone is lost right after the change, before it uploads anything", () => {
  it("a new recovery code: the new code opens the copy, and so does the password", async () => {
    const { phone } = await account();
    const { recoveryCode } = must(await phone.newCode());
    await passwordOpens(PW);
    await codeOpens(recoveryCode);
  }, 30_000);

  it("a password reset: the new password opens the copy, and so does the new recovery code", async () => {
    const { phone, code } = await account();
    const { newRecoveryCode } = must(await phone.recover(code, NEW_PW));
    await passwordOpens(NEW_PW);
    await codeOpens(newRecoveryCode);
  }, 30_000);

  it("a password reset on a new phone, itself lost: the same", async () => {
    const { code } = await account();
    const { newRecoveryCode } = must(await new Phone().recover(code, NEW_PW));
    await passwordOpens(NEW_PW);
    await codeOpens(newRecoveryCode);
  }, 30_000);

  it("several changes in a row: the last password and the last code", async () => {
    const { phone, code } = await account();
    must(await phone.recover(code, NEW_PW));
    must(await phone.newCode());
    const { recoveryCode } = must(await phone.newCode());
    await passwordOpens(NEW_PW);
    await codeOpens(recoveryCode);
  }, 30_000);
});

describe("a second phone that still holds the old keys", () => {
  it("uploads after a new recovery code: its change arrives, and the new code still opens the copy", async () => {
    const { phone } = await account();
    const second = await passwordOpens(PW);
    const { recoveryCode } = must(await phone.newCode());
    must(await second.change(5000));
    must(await second.change(5001));
    await passwordOpens(PW, 5001);
    await codeOpens(recoveryCode, 5001);
  }, 30_000);

  it("the phone that made the first code, after another phone made a newer one by recovery", async () => {
    const { phone: first, code } = await account();
    const second = new Phone();
    const { newRecoveryCode } = must(await second.recover(code, NEW_PW));
    expect(await first.change(4000)).toMatchObject({ ok: false }); // its password is out of date: refused
    must(await first.newPasswordHere(NEW_PW, PW));
    must(await first.change(6000));
    must(await second.change(6001));
    await passwordOpens(NEW_PW, 6001);
    await codeOpens(newRecoveryCode, 6001);
  }, 30_000);
});

describe("the network fails, or the app closes, halfway", () => {
  it("a new code whose answer never arrives isn't shown, and the code the person holds still opens the copy", async () => {
    const { phone, code } = await account();
    loseRelinkAnswers = true;
    expect(await phone.newCode()).toMatchObject({ ok: false });
    loseRelinkAnswers = false;
    must(await phone.change(4100)); // the phone carries on, and its uploads keep the held code working
    await passwordOpens(PW, 4100);
    await codeOpens(code, 4100);
  }, 30_000);

  it("and the same phone can make a new code afterwards", async () => {
    const { phone } = await account();
    loseRelinkAnswers = true;
    await phone.newCode();
    loseRelinkAnswers = false;
    const { recoveryCode } = must(await phone.newCode());
    await codeOpens(recoveryCode);
  }, 30_000);

  it("a reset whose answer never arrives: the same recovery code works again", async () => {
    const { phone, code } = await account();
    loseRelinkAnswers = true;
    expect(await phone.recover(code, NEW_PW)).toMatchObject({ ok: false });
    loseRelinkAnswers = false;
    must(await phone.recover(code, "a third password entirely"));
    await passwordOpens("a third password entirely");
  }, 30_000);

  it("a reset whose answer never arrives, and the phone is lost: the password typed or the code held opens it", async () => {
    const { phone, code } = await account();
    loseRelinkAnswers = true;
    await phone.recover(code, NEW_PW);
    loseRelinkAnswers = false;
    await passwordOpens(NEW_PW);
    await codeOpens(code);
  }, 30_000);

  it("the app closes after the server took the change and before this phone stored it", async () => {
    const { phone, code } = await account();
    const putBack = phone.snapshot();
    must(await phone.recover(code, NEW_PW));
    putBack();
    await passwordOpens(NEW_PW);
    await codeOpens(code); // the new code was never seen
  }, 30_000);
});

describe("the old recovery code stops once the new one is saved", () => {
  it("when the person says they've saved it", async () => {
    const { phone, code } = await account();
    const { recoveryCode } = must(await phone.newCode());
    await phone.savedTheCode();
    expect(await new Phone().recover(code, NEW_PW)).toMatchObject({ ok: false });
    await codeOpens(recoveryCode);
  }, 30_000);

  it("or at the next upload from the phone that made it", async () => {
    const { phone, code } = await account();
    const { newRecoveryCode } = must(await phone.recover(code, NEW_PW));
    must(await phone.change(4200));
    expect(await new Phone().recover(code, "yet another password")).toMatchObject({ ok: false });
    await codeOpens(newRecoveryCode, 4200);
  }, 30_000);
});

describe("a code shown at sign-in, when the backup had none", () => {
  it("is registered with the next upload, so a reset with it opens the copy", async () => {
    await account();
    store.userSync.set(EMAIL, { ...store.userSync.get(EMAIL)!, recoveryTokenHash: null, dataJson: JSON.stringify(START) });
    const phone = new Phone();
    const { recoveryCode } = must(await phone.signIn(PW));
    expect(recoveryCode).toBeTruthy();
    must(await phone.change(4300));
    expect(stored().format).toBe("essa-sealed-v2");
    await codeOpens(recoveryCode!, 4300);
  }, 30_000);
});

describe("a phone whose recovery code is out of date", () => {
  it("doesn't encrypt a readable copy under it: the copy stays as it was, and its change arrives", async () => {
    const { phone } = await account();
    // Another phone, from before encryption, replaced the code while the copy was still readable.
    store.userSync.set(EMAIL, { ...store.userSync.get(EMAIL)!, recoveryTokenHash: hash("a newer code's token"), dataJson: JSON.stringify(START) });
    must(await phone.change(4400));
    expect(stored().format).toBeUndefined();
    expect(stored().income).toBe(4400);
  }, 30_000);
});
