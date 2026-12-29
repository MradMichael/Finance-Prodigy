// A new password signs out the other devices (docs/plans/other-devices-sign-out.md): the app's own code against the real
// server. The page's part, when it asks and where it goes, is in client/app/page.signed-out-elsewhere.test.tsx.
import { it, expect, beforeAll, afterAll } from "vitest";
import { Phone, must, startPhones } from "./support/phone";
import { signUp, changePassword, getSession, updateDevicePassword, hasValidSession } from "../../client/lib/auth";
import { signOutRefusedDevice } from "../../client/lib/signedOutElsewhere";
import { markSyncRefused, isSyncRefused } from "../../client/lib/syncRefused";
import { saveData, DEFAULT_DATA } from "../../client/lib/localData";

const EMAIL = "signs-out@example.com";
const OLD = "correct horse battery";
const NEW = "a much newer password";
let phones: { stop: () => Promise<void> };
beforeAll(async () => { phones = await startPhones(); });
afterAll(() => phones.stop());

it.each([["reset with the recovery code", true], ["changed in Profile", false]])("the password is %s: the other phone is signed out and loses nothing", async (_how, reset) => {
  const mine = new Phone(EMAIL);
  const other = new Phone(EMAIL);
  mine.use();
  const { recoveryCode: code } = must(await signUp(EMAIL, "Maya", OLD));
  const { session } = must(await mine.signIn(OLD));
  await saveData({ ...DEFAULT_DATA, userName: "Maya", income: 1000, syncChoice: { enabled: true, decidedAt: "2026-12-25T10:00:00.000Z" } }, session.userId);
  must(await mine.change(1100));
  must(await other.signIn(OLD));
  must(await other.change(1200));

  if (reset) must(await mine.recover(code, NEW));
  else { mine.use(); must(await changePassword(getSession()!.userId, OLD, NEW)); }

  // The other phone changes something, and its upload is refused: what Home does with that.
  expect(await other.change(5000)).toMatchObject({ ok: false, credentialsRefused: true });
  const there = getSession()!;
  markSyncRefused(there.userId);
  expect(signOutRefusedDevice(there)).toBe(true);
  expect(hasValidSession()).toBe(false);

  // The old password opens what's here and nothing else; the new one brings the phone up to date, that change included.
  must(await other.signIn(OLD));
  expect(await other.income()).toBe(5000);
  expect(isSyncRefused(there.userId)).toBe(true);
  expect(await other.signIn(NEW)).toMatchObject({ ok: false, staleDevice: true });
  other.use();
  must(await updateDevicePassword(EMAIL, NEW, OLD));
  expect(isSyncRefused(there.userId)).toBe(false);
  must(await other.change(5100));
  const next = new Phone(EMAIL);
  must(await next.signIn(NEW));
  expect(await next.income()).toBe(5100);
}, 30_000);
