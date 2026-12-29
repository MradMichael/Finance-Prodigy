// The lock on this device's data (docs/plans/stronger-passwords.md): the password's stored hash and the envelope that
// holds the data key each say how many rounds they took. One that doesn't is from before, and took 120,000.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { signUp, signIn, recoverAccount } from "./auth";
import { rewrapPasswordOnly, unwrapWithPassword, PASSWORD_ROUNDS, setPasswordRoundsForTests, toB64, fromB64, type Envelope } from "./crypto";
import { saveData, loadData, DEFAULT_DATA } from "./localData";

const EMAIL = "maya@example.test", PW = "correct horse battery";
type Row = { id: string; pwHash: string; wrappedDekPassword: Envelope & { rounds?: number } };
const row = (): Row => JSON.parse(localStorage.getItem("essa_users_v1")!)[0];
const putRow = (r: Row) => localStorage.setItem("essa_users_v1", JSON.stringify([r]));

const e = new TextEncoder();
async function bits(password: string, salt: Uint8Array, rounds: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", e.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: salt as BufferSource, iterations: rounds, hash: "SHA-256" }, key, 256));
}
/** The two locks written out by hand, at a number of rounds. `named`: whether they say it. */
async function lockAt(dek: Uint8Array, id: string, password: string, rounds: number, named: boolean): Promise<Pick<Row, "pwHash" | "wrappedDekPassword">> {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const kek = await crypto.subtle.importKey("raw", (await bits(password, e.encode(`essa-kek-v1-${id}`), rounds)) as BufferSource, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, kek, dek as BufferSource));
  return {
    pwHash: `pbkdf2:${toB64(salt)}:${toB64(await bits(password, salt, rounds))}${named ? `:${rounds}` : ""}`,
    wrappedDekPassword: { v: 1, iv: toB64(iv), ct: toB64(ct), ...(named ? { rounds } : {}) },
  };
}
const dekNow = () => fromB64(sessionStorage.getItem("essa_ek_v1")!);

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

/** An account with something saved, its lock then set to `rounds`. */
async function accountAt(rounds: number, named: boolean): Promise<Row> {
  const made = await signUp(EMAIL, "Maya", PW);
  if (!made.ok) throw new Error(made.error);
  const signed = await signIn(EMAIL, PW);
  if (!signed.ok) throw new Error(signed.error);
  await saveData({ ...DEFAULT_DATA, income: 3456.78 }, signed.session.userId);
  putRow({ ...row(), ...(await lockAt(dekNow(), row().id, PW, rounds, named)) });
  sessionStorage.clear();
  return row();
}

describe("opening a lock", () => {
  it.each([[600_000, true], [120_000, false], [120_000, true]] as const)("made with %s rounds (said: %s): the password opens it, and another doesn't", async (rounds, named) => {
    const { id } = await accountAt(rounds, named);
    expect(await signIn(EMAIL, "not the password")).toMatchObject({ ok: false, error: "Incorrect password." });
    expect((await signIn(EMAIL, PW)).ok).toBe(true);
    expect((await loadData(id)).income).toBe(3456.78);
  });

  it("a figure that isn't a sensible number of rounds never opens anything, and never hangs", async () => {
    const r = await accountAt(120_000, false);
    for (const rounds of ["600000", 0, -5, 1.5, 1e12, null]) {
      const env = { ...r.wrappedDekPassword, rounds: rounds as number, ct: (await rewrapPasswordOnly(new Uint8Array(32), "x", r.id)).ct };
      expect(await unwrapWithPassword(PW, r.id, env)).toBeNull();
    }
    putRow({ ...r, pwHash: r.pwHash + ":1e12" });
    expect((await signIn(EMAIL, PW)).ok).toBe(true); // read as one that doesn't say
  });
});

describe("making a lock", () => {
  const rounds = (r = row()) => [Number(r.pwHash.split(":")[3]), r.wrappedDekPassword.rounds];
  beforeEach(() => setPasswordRoundsForTests(200_000)); // told apart from the 120,000 before it
  afterEach(() => { setPasswordRoundsForTests(1_000); vi.restoreAllMocks(); });

  it("600,000 rounds outside tests", () => {
    expect(PASSWORD_ROUNDS).toBe(600_000);
  });

  it("a new account's lock takes them, and says so", async () => {
    await signUp(EMAIL, "Maya", PW);
    expect(rounds()).toEqual([200_000, 200_000]);
  });

  it("a password sign-in remakes a lock from before; the data key and the saved data are untouched", async () => {
    const before = await accountAt(120_000, false);
    const saved = localStorage.getItem(`essa_data_${before.id}`);
    expect((await signIn(EMAIL, PW)).ok).toBe(true);
    const key = sessionStorage.getItem("essa_ek_v1");
    expect(rounds()).toEqual([200_000, 200_000]);
    expect(localStorage.getItem(`essa_data_${before.id}`)).toBe(saved);
    expect(row()).toEqual({ ...before, pwHash: row().pwHash, wrappedDekPassword: row().wrappedDekPassword });
    sessionStorage.clear();
    expect(await signIn(EMAIL, "not the password")).toMatchObject({ ok: false });
    expect((await signIn(EMAIL, PW)).ok).toBe(true);
    expect(sessionStorage.getItem("essa_ek_v1")).toBe(key);
    expect((await loadData(before.id)).income).toBe(3456.78);
  });

  it("once: the next sign-in changes nothing", async () => {
    await accountAt(120_000, false);
    await signIn(EMAIL, PW);
    const after = row();
    await signIn(EMAIL, PW);
    expect(row()).toEqual(after);
  });

  it("a wrong password changes nothing", async () => {
    const before = await accountAt(120_000, false);
    await signIn(EMAIL, "not the password");
    expect(row()).toEqual(before);
  });

  it("the recovery code still opens the account after its password lock was remade", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ code: "no_copy", error: "No backup found for this account." }), { status: 404 })));
    const made = await signUp(EMAIL, "Maya", PW);
    if (!made.ok) throw new Error(made.error);
    await signIn(EMAIL, PW);
    await saveData({ ...DEFAULT_DATA, income: 3456.78 }, row().id);
    putRow({ ...row(), ...(await lockAt(dekNow(), row().id, PW, 120_000, false)) });
    expect((await signIn(EMAIL, PW)).ok).toBe(true);
    expect(rounds()).toEqual([200_000, 200_000]);
    expect((await recoverAccount(EMAIL, made.recoveryCode, "a brand new password")).ok).toBe(true);
    expect(rounds()).toEqual([200_000, 200_000]);
    expect((await loadData(row().id)).income).toBe(3456.78);
    vi.unstubAllGlobals();
  });

  it("storage that refuses the write leaves the lock as it was, and the sign-in still works", async () => {
    const before = await accountAt(120_000, false);
    const set = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (k === "essa_users_v1") throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      set.call(this, k, v);
    });
    expect((await signIn(EMAIL, PW)).ok).toBe(true);
    expect(row()).toEqual(before);
    expect((await loadData(before.id)).income).toBe(3456.78);
  });

  it("another tab that changes the password meanwhile wins", async () => {
    const before = await accountAt(120_000, false);
    const theirs = { ...before, ...(await lockAt(fromB64(toB64(new Uint8Array(32).fill(3))), before.id, "their new password", 1_000, true)) };
    const digest = crypto.subtle.deriveBits.bind(crypto.subtle);
    let calls = 0;
    vi.spyOn(crypto.subtle, "deriveBits").mockImplementation((async (...a: Parameters<typeof digest>) => {
      if (++calls === 2) putRow(theirs); // after this tab checked the password, before it writes
      return digest(...a);
    }) as typeof crypto.subtle.deriveBits);
    await signIn(EMAIL, PW);
    expect(row()).toEqual(theirs);
  });
});
