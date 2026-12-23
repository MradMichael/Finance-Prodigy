// Encrypted server backup (owner, 23 Dec 2026: "Build it"; plan docs/plans/encrypted-backup.md). The backup key, its
// two wraps, the sealed copy, and what a device keeps under its own data key.
import { describe, it, expect, afterEach } from "vitest";
import {
  BACKUP_KDF_ITERATIONS, SEALED_FORMAT, SEALED_SCHEMA_OFFSET, setBackupKdfIterationsForTests, deriveWrapKey, newBackupKey,
  wrapBackupKey, unwrapBackupKey, sealCopy, openCopy, isSealedCopy, storeBackupSecrets, adoptBackupKey, backupKeyForUpload,
  openSealedCopy, keepsBackupKeys, forgetBackupKeys, backupKeysStorageKey,
} from "./backupKey";
import { DEFAULT_DATA, isFromNewerVersion, type LocalFinancials } from "./localData";

const EMAIL = "maya@example.test";
const PW = "correct horse battery";
const CODE = "K7QM-4XPZ-9RTL-2WJC";
const DATA = { ...DEFAULT_DATA, userName: "Maya", income: 1234.56, transactions: [{ id: "t1", amount: 42, currency: "USD", bucket: "WANTS", description: "Sushi with Lea", date: "2026-12-20", paymentMethod: "card", createdAt: "2026-12-20T10:00:00.000Z" }] } as unknown as LocalFinancials;
const dek = () => crypto.getRandomValues(new Uint8Array(32));

afterEach(() => { localStorage.clear(); setBackupKdfIterationsForTests(1_000); });

describe("the wrap keys", () => {
  it("use 600,000 rounds outside tests, and the same secret and email give the same key", async () => {
    expect(BACKUP_KDF_ITERATIONS).toBe(600_000);
    setBackupKdfIterationsForTests(null);
    const a = await deriveWrapKey("password", PW, EMAIL);
    setBackupKdfIterationsForTests(1_000);
    expect(a).toHaveLength(32);
    expect(await deriveWrapKey("password", PW, EMAIL)).not.toEqual(a); // a different round count is a different key
  });

  it("a recovery code is read without its dashes, spaces or case; the password exactly", async () => {
    const k = await deriveWrapKey("recovery", CODE, EMAIL);
    expect(await deriveWrapKey("recovery", "k7qm 4xpz-9rtl2wjc", EMAIL)).toEqual(k);
    expect(await deriveWrapKey("password", PW.toUpperCase(), EMAIL)).not.toEqual(await deriveWrapKey("password", PW, EMAIL));
  });

  it("the password's key isn't the recovery code's, nor another account's", async () => {
    const pw = await deriveWrapKey("password", PW, EMAIL);
    expect(await deriveWrapKey("recovery", PW, EMAIL)).not.toEqual(pw);
    expect(await deriveWrapKey("password", PW, "other@example.test")).not.toEqual(pw);
  });
});

describe("the backup key and the sealed copy", () => {
  it("a wrapped key opens with its wrap key only", async () => {
    const bk = newBackupKey();
    const w = await deriveWrapKey("password", PW, EMAIL);
    const env = await wrapBackupKey(bk, w);
    expect(await unwrapBackupKey(env, w)).toEqual(bk);
    expect(await unwrapBackupKey(env, await deriveWrapKey("password", "wrong password", EMAIL))).toBeNull();
  });

  it("a sealed copy holds nothing readable, and opens to the same data", async () => {
    const bk = newBackupKey();
    const sealed = await sealCopy(DATA, bk, { password: await wrapBackupKey(bk, await deriveWrapKey("password", PW, EMAIL)) });
    const text = JSON.stringify(sealed);
    for (const secret of ["Maya", "1234.56", "Sushi", "Lea", "transactions", "income"]) expect(text).not.toContain(secret);
    expect(isSealedCopy(sealed)).toBe(true);
    expect(sealed.format).toBe(SEALED_FORMAT);
    expect(await openCopy(sealed, bk)).toEqual(DATA);
    expect(await openCopy(sealed, newBackupKey())).toBeNull();
  });

  it("its outside version is the data's plus 1000, so older code reads it as a copy from newer code and stops", async () => {
    const bk = newBackupKey();
    const sealed = await sealCopy(DATA, bk, { password: await wrapBackupKey(bk, bk) });
    expect(sealed.schemaVersion).toBe((DATA.schemaVersion ?? 0) + SEALED_SCHEMA_OFFSET);
    expect(isFromNewerVersion(sealed as unknown as LocalFinancials)).toBe(true);
  });

  it("plain data isn't a sealed copy", () => {
    expect(isSealedCopy(DATA)).toBe(false);
    expect(isSealedCopy({ format: SEALED_FORMAT })).toBe(false);
    expect(isSealedCopy(null)).toBe(false);
  });
});

describe("what a device keeps", () => {
  it("nothing readable is stored, and Delete account's forget removes it", async () => {
    const d = dek();
    await storeBackupSecrets("u1", d, EMAIL, { password: PW, recoveryCode: CODE });
    expect(keepsBackupKeys("u1")).toBe(true);
    const raw = localStorage.getItem(backupKeysStorageKey("u1"))!;
    expect(raw).not.toContain(PW);
    expect(raw).not.toContain("K7QM");
    forgetBackupKeys("u1");
    expect(keepsBackupKeys("u1")).toBe(false);
  });

  it("the first upload makes the key, wrapped under the password and the code; later ones reuse it", async () => {
    const d = dek();
    expect(await backupKeyForUpload("u1", d)).toBeNull(); // a device signed in before this change
    await storeBackupSecrets("u1", d, EMAIL, { password: PW });
    expect(await backupKeyForUpload("u1", d)).toBeNull(); // never sealed without the recovery code's wrap
    await storeBackupSecrets("u1", d, EMAIL, { password: PW, recoveryCode: CODE });
    const first = (await backupKeyForUpload("u1", d))!;
    expect(first.wraps.recovery).toBeDefined();
    expect((await backupKeyForUpload("u1", d))!.bk).toEqual(first.bk);
    expect(await unwrapBackupKey(first.wraps.password, await deriveWrapKey("password", PW, EMAIL))).toEqual(first.bk);
    expect(await unwrapBackupKey(first.wraps.recovery!, await deriveWrapKey("recovery", CODE, EMAIL))).toEqual(first.bk);
  });

  it("a second device opens the copy with the password typed at sign-in, and with its kept key after", async () => {
    const a = dek();
    await storeBackupSecrets("ua", a, EMAIL, { password: PW, recoveryCode: CODE });
    const k = (await backupKeyForUpload("ua", a))!;
    const sealed = await sealCopy(DATA, k.bk, k.wraps);
    expect(await openSealedCopy(sealed, EMAIL, null)).toBeNull(); // nothing typed, nothing kept
    const opened = (await openSealedCopy(sealed, EMAIL, null, { password: PW }))!;
    expect(opened.data).toEqual(DATA);
    const b = dek();
    await storeBackupSecrets("ub", b, EMAIL, { password: PW }); // a second device never saw the recovery code
    await adoptBackupKey("ub", b, opened.bk, opened.wraps);
    expect((await openSealedCopy(sealed, EMAIL, { userId: "ub", dek: b }))!.data).toEqual(DATA);
    const fromB = (await backupKeyForUpload("ub", b))!;
    expect(fromB.bk).toEqual(k.bk); // both devices seal with one key
    expect(await unwrapBackupKey(fromB.wraps.recovery!, await deriveWrapKey("recovery", CODE, EMAIL))).toEqual(k.bk); // and the code still opens it
  });

  it("recovery opens it with the registered code; a wrong code doesn't", async () => {
    const a = dek();
    await storeBackupSecrets("ua", a, EMAIL, { password: PW, recoveryCode: CODE });
    const k = (await backupKeyForUpload("ua", a))!;
    const sealed = await sealCopy(DATA, k.bk, k.wraps);
    expect((await openSealedCopy(sealed, EMAIL, null, { recoveryCode: CODE.toLowerCase() }))!.data).toEqual(DATA);
    expect(await openSealedCopy(sealed, EMAIL, null, { recoveryCode: "AAAA-BBBB-CCCC-DDDD" })).toBeNull();
  });

  it("a new password or a new recovery code re-wraps the kept key, so the next upload carries the new wraps", async () => {
    const d = dek();
    await storeBackupSecrets("u1", d, EMAIL, { password: PW, recoveryCode: CODE });
    const k = (await backupKeyForUpload("u1", d))!;
    await storeBackupSecrets("u1", d, EMAIL, { password: "a brand new password", recoveryCode: "ZZZZ-YYYY-XXXX-WWWW" });
    const next = (await backupKeyForUpload("u1", d))!;
    expect(next.bk).toEqual(k.bk);
    const sealed = await sealCopy(DATA, next.bk, next.wraps);
    expect((await openSealedCopy(sealed, EMAIL, null, { password: "a brand new password" }))!.data).toEqual(DATA);
    expect((await openSealedCopy(sealed, EMAIL, null, { recoveryCode: "ZZZZ-YYYY-XXXX-WWWW" }))!.data).toEqual(DATA);
    expect(await openSealedCopy(sealed, EMAIL, null, { password: PW })).toBeNull();
  });

  it("adopting a copy keeps a recovery wrap made here over the copy's older one", async () => {
    const d = dek();
    await storeBackupSecrets("u1", d, EMAIL, { password: PW, recoveryCode: CODE });
    const k = (await backupKeyForUpload("u1", d))!;
    await storeBackupSecrets("u1", d, EMAIL, { recoveryCode: "ZZZZ-YYYY-XXXX-WWWW" });
    await adoptBackupKey("u1", d, k.bk, k.wraps); // the server's copy still holds the old code's wrap
    const sealed = await sealCopy(DATA, k.bk, (await backupKeyForUpload("u1", d))!.wraps);
    expect(await openSealedCopy(sealed, EMAIL, null, { recoveryCode: "ZZZZ-YYYY-XXXX-WWWW" })).not.toBeNull();
  });

  it("another data key opens nothing kept", async () => {
    await storeBackupSecrets("u1", dek(), EMAIL, { password: PW });
    expect(await backupKeyForUpload("u1", dek())).toBeNull();
  });
});
