// Signing up and the emailed code, in French and Arabic (docs/plans/arabic.md, part 5; docs/plans/email-code.md): as
// daily-screens.languages.test.tsx, no English is left and no place in a sentence is left unfilled.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";

const ROUTER = { replace: vi.fn(), push: vi.fn(), back: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
const auth = vi.hoisted(() => ({ signUp: vi.fn(), signIn: vi.fn() }));
vi.mock("../../lib/auth", () => ({ getSession: () => null, accountHere: () => false, signUp: () => auth.signUp(), signIn: () => auth.signIn(), confirmRecoveryCodeSaved: vi.fn() }));
const elsewhere = vi.hoisted(() => ({ synced: false }));
vi.mock("../../lib/syncService", () => ({ checkEmailExists: async () => elsewhere.synced, markAutoPulled: vi.fn() }));
const code = vi.hoisted(() => ({ on: vi.fn(), send: vi.fn(), check: vi.fn(), confirmed: false }));
vi.mock("../../lib/emailCode", () => ({
  emailCodesOn: () => code.on(), sendEmailCode: () => code.send(), checkEmailCode: () => code.check(), keepEmailTicket: vi.fn(), emailConfirmedHere: () => code.confirmed,
}));

import ConfirmEmailDialog from "../../components/ConfirmEmailDialog";
import EmailAddress from "../../components/EmailAddress";
import { checkEachAfter, checkWords, pressWord } from "../../components/everyWord.fixture";
import { EMAIL_CODE } from "../../lib/emailCodeMessages";
import { SERVER_MESSAGES } from "../../lib/serverMessages";
import { said, speak } from "../../lib/words";
import SignUpPage from "./page";

const SESSION = { userId: "u1", email: "1@2.33", name: "7" };
const PASSWORD = "1234567890";

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  elsewhere.synced = false; code.confirmed = false;
  code.on.mockResolvedValue(true); code.send.mockResolvedValue({ kind: "sent" });
  auth.signUp.mockResolvedValue({ ok: true, recoveryCode: "1-2" });
});
afterEach(() => { speak("en", {}); cleanup(); vi.useRealTimers(); vi.clearAllMocks(); });

const pass = (ms = 700) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const boxes = () => [...document.querySelectorAll("input")];
const send = async (...typed: string[]) => {
  boxes().forEach((box, i) => fireEvent.change(box, { target: { value: typed[i] } }));
  await pass();
  fireEvent.submit(document.querySelector("form")!);
  await pass();
};
const shows = (sentence: string) => waitFor(() => expect(document.body.textContent).toContain(said(sentence)));
const page = (use: () => Promise<void>) => checkEachAfter(() => <SignUpPage />, async () => { await pass(); await use(); });
const fill = (again = PASSWORD) => send("7", SESSION.email, PASSWORD, again);

it("signing up: as it opens, an address with a backup elsewhere, and two passwords that differ", async () => {
  await page(async () => {});
  elsewhere.synced = true;
  await page(() => fill("1"));
});

it("an account that's refused, one that's made, and one that's made but not signed in", async () => {
  code.on.mockResolvedValue(false);
  auth.signUp.mockResolvedValue({ ok: false, error: SERVER_MESSAGES[0] });
  await page(async () => { await fill(); await shows(SERVER_MESSAGES[0]); });
  auth.signUp.mockResolvedValue({ ok: true, recoveryCode: "1-2" });
  await page(async () => { await fill(); await shows("1-2"); });
  auth.signIn.mockResolvedValue({ ok: false, error: SERVER_MESSAGES[0] });
  await page(async () => {
    await fill();
    fireEvent.click(document.querySelector("input[type=checkbox]")!);
    pressWord("Continue");
    await pass();
    await shows(SERVER_MESSAGES[0]);
  });
});

it("the code: sent, on its way, and not sent", async () => {
  for (const answer of [{ kind: "sent" }, { kind: "unavailable" }, { kind: "unreachable" }, { kind: "wait", seconds: 900 }]) {
    code.send.mockResolvedValue(answer);
    await page(() => fill());
  }
  code.send.mockReturnValue(new Promise(() => {}));
  await page(() => fill());
});

it("the code: too short, wrong, too old, tried too often and not checked", async () => {
  await page(async () => { await fill(); await send("12"); });
  for (const answer of [{ kind: "wrong", triesLeft: 2 }, { kind: "wrong", triesLeft: 0 }, { kind: "expired" }, { kind: "wait", seconds: 40 }, { kind: "unreachable" }]) {
    code.check.mockResolvedValue(answer);
    await page(async () => { await fill(); await send("123456"); });
  }
  code.check.mockReturnValue(new Promise(() => {}));
  await page(async () => { await fill(); await send("123456"); });
});

it("the address in Profile: not confirmed yet, waiting for it, confirmed, and being asked for the code", async () => {
  for (const waiting of [false, true]) await checkEachAfter(() => <EmailAddress session={SESSION} waiting={waiting} onConfirmed={vi.fn()} />, async () => { await pass(); pressWord("Confirm email"); await pass(); });
  code.confirmed = true;
  await checkEachAfter(() => <EmailAddress session={SESSION} onConfirmed={vi.fn()} />, () => pass());
  await checkEachAfter(() => <ConfirmEmailDialog session={SESSION} onConfirmed={vi.fn()} onClose={vi.fn()} />, () => pass());
});

it("everything confirming an address can say", () => {
  const { sending, sent, wrong, wait } = EMAIL_CODE;
  checkWords(() => [
    ...(Object.keys(EMAIL_CODE) as (keyof typeof EMAIL_CODE)[]).map((k) => EMAIL_CODE[k]).filter((v) => typeof v === "string"),
    sending(SESSION.email), sent(SESSION.email), ...[0, 1, 2, 3].map(wrong), ...[1, 2, 40, 89, 91, 900, 20 * 3600].map(wait),
  ]);
});
