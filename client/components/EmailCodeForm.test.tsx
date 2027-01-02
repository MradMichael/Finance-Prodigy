// docs/plans/email-code.md: the box for the emailed code.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { StrictMode } from "react";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

const send = vi.fn();
const check = vi.fn();
vi.mock("../lib/emailCode", () => ({ sendEmailCode: (...a: unknown[]) => send(...a), checkEmailCode: (...a: unknown[]) => check(...a) }));

import EmailCodeForm from "./EmailCodeForm";
import { EMAIL_CODE } from "../lib/emailCodeMessages";
import { ThemeProvider } from "../contexts/ThemeContext";

const A = "new-person@example.com";
const did = { onConfirmed: vi.fn(), onOff: vi.fn(), onSkip: vi.fn(), onChangeEmail: vi.fn() };
beforeEach(() => {
  send.mockReset().mockResolvedValue({ kind: "sent" });
  check.mockReset().mockResolvedValue({ kind: "right", ticket: "T" });
  for (const f of Object.values(did)) f.mockReset();
});
afterEach(cleanup);

const open = (props: Partial<typeof did> = did) => act(async () => {
  render(<StrictMode><ThemeProvider><EmailCodeForm email={A} onConfirmed={did.onConfirmed} onOff={did.onOff} {...props} /></ThemeProvider></StrictMode>);
});
const box = () => screen.getByLabelText(EMAIL_CODE.label) as HTMLInputElement;
const press = (name: string) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
const enter = async (code: string) => { fireEvent.change(box(), { target: { value: code } }); await press(EMAIL_CODE.confirm); };
const problem = () => screen.getByRole("alert").textContent;

it("sends one code as it opens, and says where to", async () => {
  await open();
  expect(send).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("status").textContent).toBe(EMAIL_CODE.sent(A));
});

it("a phone offers the code and shows numbers", async () => {
  await open();
  expect(box().getAttribute("autocomplete")).toBe("one-time-code");
  expect(box().getAttribute("inputmode")).toBe("numeric");
});

it("the right code is passed on; a pasted one with a space works", async () => {
  await open();
  await enter("123 456");
  expect(check).toHaveBeenCalledWith(A, "123456");
  expect(did.onConfirmed).toHaveBeenCalledWith("T");
});

it("a code typed or pasted in Arabic digits works", async () => {
  await open();
  await enter("\u0661\u0662\u0663 \u06F4\u06F5\u06F6");
  expect(box().value).toBe("123456");
  expect(check).toHaveBeenCalledWith(A, "123456");
});

it("too few digits aren't sent", async () => {
  await open();
  await enter("1234");
  expect(check).not.toHaveBeenCalled();
  expect(problem()).toBe(EMAIL_CODE.sixDigits);
});

it.each([
  [{ kind: "wrong", triesLeft: 3 }, EMAIL_CODE.wrong(3)],
  [{ kind: "wrong", triesLeft: 0 }, EMAIL_CODE.wrong(0)],
  [{ kind: "expired" }, EMAIL_CODE.expired],
  [{ kind: "unreachable" }, EMAIL_CODE.notChecked],
])("%j is said, and what was typed stays", async (answer, words) => {
  check.mockResolvedValue(answer);
  await open();
  await enter("123456");
  expect(problem()).toBe(words);
  expect(box().value).toBe("123456");
  expect(did.onConfirmed).not.toHaveBeenCalled();
});

it.each([
  [{ kind: "unavailable" }, EMAIL_CODE.unavailable],
  [{ kind: "unreachable" }, EMAIL_CODE.notSent],
  [{ kind: "wait", seconds: 7200 }, EMAIL_CODE.wait(7200)],
])("%j when sending: said, never as sent, and skipping still works", async (answer, words) => {
  send.mockResolvedValue(answer);
  await open();
  expect(problem()).toBe(words);
  expect(screen.getByRole("status").textContent).toBe("");
  await press(EMAIL_CODE.skip);
  expect(did.onSkip).toHaveBeenCalledTimes(1);
});

it("opened again within a minute: the code already sent still works, so it says sent", async () => {
  send.mockResolvedValue({ kind: "wait", seconds: 35 });
  await open();
  expect(screen.getByRole("status").textContent).toBe(EMAIL_CODE.sent(A));
  await press(EMAIL_CODE.again);
  expect(problem()).toBe(EMAIL_CODE.wait(35));
});

it("a server that doesn't ask for codes ends it", async () => {
  send.mockResolvedValue({ kind: "off" });
  await open();
  expect(did.onOff).toHaveBeenCalledTimes(1);
});

it("Skip and Change email show only where they lead somewhere", async () => {
  await open({});
  expect(screen.queryByRole("button", { name: EMAIL_CODE.skip })).toBeNull();
  expect(screen.queryByRole("button", { name: EMAIL_CODE.changeEmail })).toBeNull();
});
