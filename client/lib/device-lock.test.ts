// The lock on this device's data (docs/plans/stronger-passwords.md): the password's stored hash and the envelope that
// holds the data key each say how many rounds they took. One that doesn't is from before, and took 120,000.
import { describe, it, expect, beforeEach } from "vitest";
import { signUp, signIn } from "./auth";
import { rewrapPasswordOnly, unwrapWithPassword, toB64, fromB64, type Envelope } from "./crypto";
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
