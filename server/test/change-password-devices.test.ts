// Changing the password from Profile (docs/plans/change-password.md): the app's own code against the real server.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { Phone, must, startPhones, offline } from "./support/phone";
import { store } from "./support/fakePrisma";
import { hash } from "./support/http";
import { signUp, changePassword, getSession, signOut, updateDevicePassword } from "../../client/lib/auth";
import { initSyncToken, deriveRecoveryToken } from "../../client/lib/crypto";
import { CHANGE_PASSWORD } from "../../client/lib/passwordMessages";
import { isSyncRefused, markSyncRefused } from "../../client/lib/syncRefused";
import { saveData, DEFAULT_DATA, type LocalFinancials } from "../../client/lib/localData";

const EMAIL = "new-password@example.com";
const OLD = "correct horse battery";
const NEW = "a much newer password";
const CODE = "K7QM-4XPZ-9RTL-2WJC";
const START: LocalFinancials = { ...DEFAULT_DATA, userName: "Maya", income: 3456.78, syncChoice: { enabled: true, decidedAt: "2026-12-25T10:00:00.000Z" } };

let phones: { stop: () => Promise<void> };
beforeAll(async () => { phones = await startPhones(); });
afterAll(() => phones.stop());

const kept = () => store.userSync.get(EMAIL)!;
const change = (p: Phone, current = OLD, next = NEW) => { p.use(); return changePassword(getSession()!.userId, current, next); };
const PATH = "/api/sync/change-password";

async function readable(): Promise<{ phone: Phone; code: string }> {
  const phone = new Phone(EMAIL);
  phone.use();
  store.seedUserSync({ email: EMAIL, dataJson: JSON.stringify(START), authTokenHash: hash(await initSyncToken(OLD, EMAIL)), recoveryTokenHash: hash(await deriveRecoveryToken(CODE, EMAIL)) });
  must(await phone.signIn(OLD));
  return { phone, code: CODE };
}
async function encrypted(): Promise<{ phone: Phone; code: string }> {
  const phone = new Phone(EMAIL);
  phone.use();
  const { recoveryCode: code } = must(await signUp(EMAIL, "Maya", OLD));
  const { session } = must(await phone.signIn(OLD));
  await saveData(START, session.userId);
  must(await phone.change(3456.78));
  expect(JSON.parse(kept().dataJson).format).toBe("essa-sealed-v2");
  return { phone, code };
}

for (const [kind, account] of [["a readable backup", readable], ["an encrypted backup", encrypted]] as const) {
  describe(kind, () => {
    let phone: Phone; let code: string;
    beforeEach(async () => { ({ phone, code } = await account()); });

    it("the new password opens this phone and a new one, the old one neither, and backup goes on without a sign-in", async () => {
      must(await change(phone));
      must(await phone.change(4000));
      const next = new Phone(EMAIL);
      expect((await next.signIn(OLD)).ok).toBe(false);
      must(await next.signIn(NEW));
      expect(await next.income()).toBe(4000);
      phone.use(); signOut();
      expect((await phone.signIn(OLD)).ok).toBe(false);
      must(await phone.signIn(NEW));
      expect(await phone.income()).toBe(4000);
    }, 30_000);

    it("the recovery code is the same one, and still opens the backup", async () => {
      must(await change(phone));
      must(await phone.change(4000));
      const lost = new Phone(EMAIL);
      must(await lost.recover(code, "yet another password"));
      expect(await lost.income()).toBe(4000);
    }, 30_000);

    it("the other phone keeps its data: the new password brings it up to date, with what it hadn't backed up", async () => {
      const other = new Phone(EMAIL);
      must(await other.signIn(OLD));
      must(await change(phone));
      expect(await other.change(5000)).toMatchObject({ ok: false, credentialsRefused: true });
      expect(await other.signIn(NEW)).toMatchObject({ ok: false, staleDevice: true });
      other.use();
      must(await updateDevicePassword(EMAIL, NEW, OLD));
      expect(await other.income()).toBe(5000);
      must(await other.change(5100));
    }, 30_000);

    it("the answer is lost: the same change is asked for once more and stands", async () => {
      let asked = 0;
      phone.network = async (path, _body, answer) => {
        const res = await answer();
        if (path.endsWith(PATH) && res.status === 200 && ++asked === 1) throw new TypeError("Failed to fetch");
        return res;
      };
      must(await change(phone));
      expect(asked).toBe(2);
      phone.network = null;
      must(await phone.change(4000));
      must(await new Phone(EMAIL).signIn(NEW));
    }, 30_000);

    it("no answer at all, though the server took it: this phone keeps the old password, and trying again finishes it", async () => {
      phone.network = async (path, _body, answer) => {
        const res = await answer();
        if (path.endsWith(PATH) && res.status === 200) throw new TypeError("Failed to fetch");
        return res;
      };
      expect(await change(phone)).toEqual({ ok: false, error: CHANGE_PASSWORD.noAnswer });
      phone.network = null;
      phone.use(); signOut();
      must(await phone.signIn(OLD)); // still opens here
      must(await change(phone));
      must(await phone.change(4000));
      const next = new Phone(EMAIL);
      must(await next.signIn(NEW));
      expect(await next.income()).toBe(4000);
    }, 30_000);

    it("the app is closed after the server's part: the old password opens this phone, and the new one finishes it", async () => {
      phone.use();
      const closed = phone.snapshot();
      must(await change(phone));
      closed();
      must(await phone.signIn(OLD));
      expect(await phone.income()).toBe(3456.78);
      signOut();
      expect(await phone.signIn(NEW)).toMatchObject({ ok: false, staleDevice: true });
      phone.use();
      must(await updateDevicePassword(EMAIL, NEW, OLD));
      must(await phone.change(4000));
      signOut();
      must(await phone.signIn(NEW));
    }, 30_000);

    it("with no connection nothing changes", async () => {
      phone.network = offline;
      expect(await change(phone)).toEqual({ ok: false, error: CHANGE_PASSWORD.noAnswer });
      phone.network = null;
      must(await phone.change(4000));
      must(await new Phone(EMAIL).signIn(OLD));
    }, 30_000);

    it("another phone uploads while it's being changed: its change isn't lost", async () => {
      const other = new Phone(EMAIL);
      must(await other.signIn(OLD));
      let once = false;
      phone.network = async (path, body, answer) => {
        if (path.endsWith(PATH) && !once && (body.rewrap || kind === "a readable backup")) {
          once = true;
          must(await other.change(7000));
          phone.use();
        }
        return answer();
      };
      must(await change(phone));
      phone.network = null;
      expect(once).toBe(true);
      const next = new Phone(EMAIL);
      must(await next.signIn(NEW));
      expect(await next.income()).toBe(7000);
    }, 30_000);

    it("this phone's password is out of date: it says so and changes nothing", async () => {
      const other = new Phone(EMAIL);
      must(await other.signIn(OLD));
      must(await change(phone));
      expect(await change(other, OLD, "a third password")).toEqual({ ok: false, error: CHANGE_PASSWORD.newerPassword });
      must(await new Phone(EMAIL).signIn(NEW));
    }, 30_000);

    it("another tab, still open with the old password, stops backup here: the next sign-in with the new one goes on", async () => {
      phone.use();
      const { userId } = getSession()!;
      must(await change(phone));
      markSyncRefused(userId); // that tab's refused upload
      signOut();
      phone.network = offline;
      must(await phone.signIn(NEW));
      expect(isSyncRefused(userId)).toBe(true);
      signOut();
      phone.network = null;
      must(await phone.signIn(NEW));
      expect(isSyncRefused(userId)).toBe(false);
      must(await phone.change(4000));
    }, 30_000);

    it("a password changed here and then again elsewhere: this phone asks once, and sends nothing at later sign-ins", async () => {
      const other = new Phone(EMAIL);
      must(await change(phone));
      must(await other.signIn(NEW));
      must(await change(other, NEW, "a third password"));
      phone.use();
      markSyncRefused(getSession()!.userId);
      let asked = 0;
      phone.network = async (_p, _b, answer) => { asked++; return answer(); };
      for (let i = 0; i < 3; i++) { phone.use(); signOut(); must(await phone.signIn(NEW)); }
      expect(asked).toBe(1);
      expect(isSyncRefused(getSession()!.userId)).toBe(true);
    }, 30_000);
  });
}

describe("no backup on the server", () => {
  it("only the phone changes, and the first backup later goes up under the new password", async () => {
    const phone = new Phone(EMAIL);
    phone.use();
    const { recoveryCode: code } = must(await signUp(EMAIL, "Maya", OLD));
    const { session } = must(await phone.signIn(OLD));
    await saveData(START, session.userId);
    must(await change(phone));
    expect(store.writes).toEqual([]);
    signOut();
    expect((await phone.signIn(OLD)).ok).toBe(false);
    must(await phone.signIn(NEW));
    must(await phone.change(4000));
    must(await new Phone(EMAIL).signIn(NEW));
    must(await new Phone(EMAIL).recover(code, "yet another password"));
  }, 30_000);
});

describe("what's typed", () => {
  it("a wrong current password, a short new one and the same one again are refused before the server is asked", async () => {
    const { phone } = await readable();
    let asked = 0;
    phone.network = async (_p, _b, answer) => { asked++; return answer(); };
    expect(await change(phone, "not the password")).toEqual({ ok: false, error: CHANGE_PASSWORD.wrongCurrent });
    expect(await change(phone, OLD, "short")).toEqual({ ok: false, error: CHANGE_PASSWORD.tooShort });
    expect(await change(phone, OLD, OLD)).toEqual({ ok: false, error: CHANGE_PASSWORD.same });
    expect(asked).toBe(0);
    must(await phone.signIn(OLD));
  }, 30_000);
});
