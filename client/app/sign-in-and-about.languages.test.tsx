// Sign-in, account recovery, About and the page shown when one fails, in French and Arabic (docs/plans/arabic.md, part 5):
// as daily-screens.languages.test.tsx, no English is left and no place in a sentence is left unfilled.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";

const ROUTER = { replace: vi.fn(), push: vi.fn(), back: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
const auth = vi.hoisted(() => ({ signIn: vi.fn(), update: vi.fn(), restart: vi.fn(), recover: vi.fn() }));
vi.mock("../lib/auth", () => ({
  getSession: () => null, signIn: () => auth.signIn(), updateDevicePassword: () => auth.update(), restartDeviceFromServer: () => auth.restart(),
  recoverAccount: () => auth.recover(), confirmRecoveryCodeSaved: vi.fn(),
}));
const phone = vi.hoisted(() => ({ account: vi.fn(), unlock: vi.fn(), offer: vi.fn() }));
vi.mock("../lib/deviceUnlock", async (real) => ({
  ...(await real<object>()), deviceUnlockAccount: () => phone.account(), unlockWithDevice: () => phone.unlock(), canOfferDeviceUnlock: async () => phone.offer(),
  wasDeviceUnlockDeclined: () => false,
}));
const here = vi.hoisted(() => ({ online: true, signedOut: null as string | null }));
vi.mock("../lib/useOnline", () => ({ useOnline: () => here.online }));
vi.mock("../lib/signedOutElsewhere", async (real) => ({ ...(await real<object>()), takeSignedOutNote: () => here.signedOut }));

import { checkEach, checkEachAfter, checkWords, pressWord } from "../components/everyWord.fixture";
import { DEVICE_UNLOCK } from "../lib/deviceUnlock";
import { SERVER_MESSAGES } from "../lib/serverMessages";
import { said, speak, t } from "../lib/words";
import AboutPage from "./about/page";
import ErrorPage from "./error";
import RecoverPage from "./recover/page";
import SignInPage from "./sign-in/page";

const SESSION = { userId: "u1", email: "1@2", name: "7" };
const REFUSED = { ok: false, error: SERVER_MESSAGES[0] };

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  here.online = true; here.signedOut = null;
  phone.account.mockReturnValue(null); phone.offer.mockReturnValue(false); phone.unlock.mockResolvedValue({ ok: false, error: "" });
});
afterEach(() => { speak("en", {}); cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const pass = () => act(async () => { await vi.advanceTimersByTimeAsync(400); });
const type = (...typed: string[]) => [...document.querySelectorAll("input")].forEach((box, i) => fireEvent.change(box, { target: { value: typed[i] } }));
const send = async (...typed: string[]) => { type(...typed); fireEvent.submit(document.querySelector("form")!); await pass(); };
const shows = (sentence: string) => waitFor(() => expect(document.body.textContent).toContain(said(sentence)));

it("signing in: as it opens, offline, after another device signed this one out, and refused", async () => {
  checkEach(() => <SignInPage />);
  here.online = false; here.signedOut = "1@2";
  await checkEachAfter(() => <SignInPage />, pass);
  here.online = true; here.signedOut = null;
  auth.signIn.mockResolvedValue(REFUSED);
  await checkEachAfter(() => <SignInPage />, async () => { await send("1@2", "3"); await shows(SERVER_MESSAGES[0]); });
});

it("a device whose password changed elsewhere: the one before, or starting from the backup", async () => {
  auth.signIn.mockResolvedValue({ ok: false, error: "", staleDevice: true });
  auth.update.mockResolvedValue(REFUSED); auth.restart.mockResolvedValue(REFUSED);
  await checkEachAfter(() => <SignInPage />, async () => { await send("1@2", "3"); await send("4"); await shows(SERVER_MESSAGES[0]); });
  await checkEachAfter(() => <SignInPage />, async () => { await send("1@2", "3"); pressWord("I don't remember it"); pressWord("Start from the backup"); await pass(); await shows(SERVER_MESSAGES[0]); });
});

it("the fingerprint: offered, used, and when it's switched off", async () => {
  auth.signIn.mockResolvedValue({ ok: true, session: SESSION });
  phone.offer.mockReturnValue(true);
  await checkEachAfter(() => <SignInPage />, async () => { await send("1@2", "3"); await shows("Unlock with your fingerprint next time?"); });
  phone.account.mockReturnValue({ userId: "u1", email: "1@2" });
  phone.unlock.mockImplementation(async () => ({ ok: false, error: DEVICE_UNLOCK.switchedOff }));
  await checkEachAfter(() => <SignInPage />, async () => { await pass(); await shows(DEVICE_UNLOCK.switchedOff); });
  checkWords(() => Object.values(DEVICE_UNLOCK));
});

it("recovering an account: as it opens, two passwords that differ, refused, and the new code", async () => {
  checkEach(() => <RecoverPage />);
  await checkEachAfter(() => <RecoverPage />, () => send("1@2", "3", "4", "5"));
  auth.recover.mockResolvedValue(REFUSED);
  await checkEachAfter(() => <RecoverPage />, async () => { await send("1@2", "3", "4", "4"); await shows(SERVER_MESSAGES[0]); });
  auth.recover.mockResolvedValue({ ok: true, session: SESSION, newRecoveryCode: "1-2" });
  await checkEachAfter(() => <RecoverPage />, () => send("1@2", "3", "4", "4"));
});

it("About, with each answer open, each rating, and after an opinion is sent", () => {
  for (const nth of [0, 1, 2, 3]) checkEach(() => <AboutPage />, () => fireEvent.click([...document.querySelectorAll("button")].filter((b) => b.textContent!.endsWith("+"))[nth]));
  for (const nth of [0, 1, 2, 3, 4]) checkEach(() => <AboutPage />, () => fireEvent.click([...document.querySelectorAll("button")].filter((b) => b.textContent === "⭐")[nth]));
  const sent: string[] = [];
  vi.stubGlobal("location", { ...window.location, set href(to: string) { sent.push(decodeURIComponent(to)); } });
  checkEach(() => <AboutPage />, () => { fireEvent.change(document.querySelector("textarea")!, { target: { value: "*" } }); fireEvent.submit(document.querySelector("form")!); expect(sent.at(-1)).toContain(t("ESSA feedback")); });
  vi.unstubAllGlobals();
});

it("a page that failed", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  checkEach(() => <ErrorPage error={new Error("*")} reset={vi.fn()} />);
});

it("what our server answers", () => checkWords(() => SERVER_MESSAGES.map(said)));
