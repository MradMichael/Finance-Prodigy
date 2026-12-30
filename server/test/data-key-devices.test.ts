// An older account's data key replaced (docs/plans/older-data-keys.md): the app's own code against the real server.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { Phone, must, startPhones } from "./support/phone";
import { store } from "./support/fakePrisma";
import { hash } from "./support/http";
import { signUp, signOut, strengthenDataKey, confirmRecoveryCodeSaved, getSession } from "../../client/lib/auth";
import { initSyncToken, deriveRecoveryToken } from "../../client/lib/crypto";
import { strongerKeyNeed } from "../../client/lib/dataKey";
import { isSyncRefused } from "../../client/lib/syncRefused";
import { pullFromServer } from "../../client/lib/syncService";
import { saveData, loadData, DEFAULT_DATA, type LocalFinancials } from "../../client/lib/localData";
import { makeOlder, readRow, putRow, keyInThisTab } from "../../client/lib/olderAccount.fixture";

const EMAIL = "older@example.com";
const PW = "correct horse battery";
const NEXT = "a much newer password";
const ELSEWHERE = "K7QM-4XPZ-9RTL-2WJC";
const START: LocalFinancials = { ...DEFAULT_DATA, userName: "Maya", income: 3456.78, syncChoice: { enabled: true, decidedAt: "2026-12-25T10:00:00.000Z" } };

let phones: { stop: () => Promise<void> };
beforeAll(async () => { phones = await startPhones(); });
afterAll(() => phones.stop());
const kept = () => store.userSync.get(EMAIL)!;
const sealed = () => JSON.parse(kept().dataJson).format === "essa-sealed-v2";
const idHere = () => getSession()!.userId;

/** The older phone: its data key was made from the password, and it holds the code it was given. */
async function olderPhone(encrypted: boolean): Promise<{ phone: Phone; code: string }> {
  const phone = new Phone(EMAIL);
  phone.use();
  must(await signUp(EMAIL, "Maya", PW));
  must(await phone.signIn(PW));
  await saveData(START, idHere());
  const { recoveryCode: code } = await makeOlder(EMAIL, PW, keyInThisTab());
  phone.use();
  if (!encrypted) localStorage.removeItem(`essa_backup_keys_${readRow(EMAIL).id}`); // from before backups were encrypted
  must(await phone.signIn(PW));
  if (encrypted) await (await import("../../client/lib/backupKey")).storeBackupSecrets(idHere(), keyInThisTab(), EMAIL, { recoveryCode: code });
  must(await phone.change(3456.78));
  expect(sealed()).toBe(encrypted);
  return { phone, code };
}
const strengthen = async (p: Phone) => { p.use(); return must(await strengthenDataKey(idHere(), PW)); };

for (const [kind, encrypted] of [["a readable backup", false], ["an encrypted backup", true]] as const) {
  describe(kind, () => {
    let phone: Phone; let code: string;
    beforeEach(async () => { ({ phone, code } = await olderPhone(encrypted)); });

    it("the key is replaced, backup goes on, and it's encrypted from the next upload", async () => {
      expect(strongerKeyNeed(idHere())).toBe("key");
      const r = await strengthen(phone);
      expect(r).toMatchObject({ replaced: true });
      expect(await phone.income()).toBe(3456.78);
      await confirmRecoveryCodeSaved();
      expect(strongerKeyNeed(idHere())).toBeNull();
      must(await phone.change(4000));
      expect(sealed()).toBe(true);
      signOut();
      must(await phone.signIn(PW));
      expect(await phone.income()).toBe(4000);
      must(await phone.change(4100));
    }, 30_000);

    it("the new code resets the password here and on a phone that was never signed in; the one before it doesn't", async () => {
      const { recoveryCode } = await strengthen(phone);
      await confirmRecoveryCodeSaved();
      must(await phone.change(4000));
      expect((await new Phone(EMAIL).recover(code, NEXT)).ok).toBe(false);
      const lost = new Phone(EMAIL);
      must(await lost.recover(recoveryCode!, NEXT));
      expect(await lost.income()).toBe(4000);
      phone.use(); signOut();
      expect(await phone.signIn(NEXT)).toMatchObject({ ok: false, staleDevice: true }); // the reset was on the other phone
    }, 30_000);

    it("a reset with the new code on this very phone keeps what wasn't backed up", async () => {
      const { recoveryCode } = await strengthen(phone);
      await confirmRecoveryCodeSaved();
      phone.use();
      await saveData({ ...(await loadData(idHere())), income: 4321 }, idHere());
      signOut();
      must(await phone.recover(recoveryCode!, NEXT));
      expect(await phone.income()).toBe(4321);
      must(await phone.change(4400));
      must(await new Phone(EMAIL).signIn(NEXT));
    }, 30_000);

    it("the other phone needs nothing: its password, its data and its backup go on", async () => {
      const other = new Phone(EMAIL);
      must(await other.signIn(PW));
      await strengthen(phone);
      must(await phone.change(4000));
      other.use();
      expect((await pullFromServer(EMAIL)).ok).toBe(true); // what the app does on opening
      must(await other.change(5000));
      other.use();
      expect(isSyncRefused(idHere())).toBe(false);
      signOut();
      must(await other.signIn(PW));
      expect(await other.income()).toBe(5000);
    }, 30_000);

    it("the other phone, open all along: one that sent readable copies stops and asks for a sign-in, and keeps its change", async () => {
      const other = new Phone(EMAIL);
      must(await other.signIn(PW));
      await strengthen(phone);
      must(await phone.change(4000));
      expect((await other.change(5000)).ok).toBe(encrypted);
      other.use(); signOut();
      must(await other.signIn(PW));
      expect(await other.income()).toBe(5000);
      other.use();
      expect((await pullFromServer(EMAIL)).ok).toBe(true);
      must(await other.change(5100));
    }, 30_000);

    it("closed at any point after the server took the new code: the password still opens the data here", async () => {
      phone.use();
      const asBefore = phone.snapshot();
      await strengthen(phone);
      asBefore();
      must(await phone.signIn(PW));
      expect(await phone.income()).toBe(3456.78);
      expect(strongerKeyNeed(idHere())).toBe("key");
      must(await phone.change(4000));
    }, 30_000);

    it("the fingerprint's saved key from before is refused; the password opens it", async () => {
      phone.use();
      const { getActiveDek, getSyncToken, toB64 } = await import("../../client/lib/crypto");
      const { restoreUnlockedSession } = await import("../../client/lib/auth");
      const saved = { userId: idHere(), email: EMAIL, dek: toB64(getActiveDek()!), syncToken: getSyncToken()! };
      await strengthen(phone);
      signOut();
      expect(restoreUnlockedSession(saved)).toBe(false);
      must(await phone.signIn(PW));
      expect(phone.reopenWithFingerprint()).toBe(false); // it saved no id; the real one saves it (lib/deviceUnlock.ts)
      must(await phone.signIn(PW));
      expect(await phone.income()).toBe(3456.78);
    }, 30_000);
  });
}

describe("the backup's recovery code came from another phone", () => {
  it.each([["this phone has no code of its own", false], ["this phone's own code was never the backup's", true]] as const)("%s: the key is replaced, no code is shown, and the backup's code opens it all", async (_name, own) => {
    const phone = new Phone(EMAIL);
    phone.use();
    must(await signUp(EMAIL, "Maya", PW));
    must(await phone.signIn(PW));
    await saveData(START, idHere());
    await makeOlder(EMAIL, PW, keyInThisTab());
    if (!own) { const { recoveryTokenEnc: _none, ...row } = readRow(EMAIL); putRow(row); }
    localStorage.removeItem(`essa_backup_keys_${readRow(EMAIL).id}`);
    store.seedUserSync({ email: EMAIL, dataJson: JSON.stringify(START), authTokenHash: hash(await initSyncToken(PW, EMAIL)), recoveryTokenHash: hash(await deriveRecoveryToken(ELSEWHERE, EMAIL)) });
    must(await phone.signIn(PW));
    const r = await strengthen(phone);
    expect(r).toMatchObject({ replaced: true });
    expect(r.recoveryCode).toBeUndefined();
    expect(strongerKeyNeed(idHere())).toBeNull();
    must(await phone.change(4000));
    signOut();
    must(await phone.recover(ELSEWHERE, NEXT));
    expect(await phone.income()).toBe(4000);
    const pulled = await pullFromServer(EMAIL);
    expect(pulled.ok).toBe(true);
  }, 30_000);
});
