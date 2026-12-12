// TODO 142 (AUDIT 2.4.190; plan B, owner-approved): one function behind both sign-out buttons. Not behind its last backup:
// out at once. Behind: a dialog, the upload, then out. The first try that times out (15 s) is retried once by itself; a
// second timeout, or any try that fails outright, says so (B-S3). "Sign out now" is there throughout. "Stay signed in",
// Escape, a tap outside and Back keep the person in.
// TODO 149 (AUDIT 2.4.199, 2.4.200; owner-decided 2026-12-01): an upload of this sign-out that lands after B-S3 turns it
// into B-S7; one that lands during B-S1 signs out, whichever try it was; an older sign-out's counts for nothing; a kept
// backup (declined) isn't an upload; a refused password is said (B-S8), with no request and no "Try again".
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act, within } from "@testing-library/react";
import type { LocalFinancials } from "../lib/localData";
import type { BackUpOutcome } from "../lib/signOutBackup";

const ROUTER = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
const signOut = vi.fn();
vi.mock("../lib/auth", () => ({ signOut: () => signOut() }));
const forgetUnlock = vi.fn();
vi.mock("../lib/deviceUnlock", () => ({ forgetDeviceUnlock: () => forgetUnlock() }));
const clearReminders = vi.fn(async () => {});
vi.mock("../lib/phoneReminders", () => ({ clearPhoneReminders: () => clearReminders() }));
const behind = vi.fn<(u: string, d: LocalFinancials) => Promise<boolean>>();
const backUp = vi.fn<(u: string, e: string, d: LocalFinancials) => Promise<BackUpOutcome>>();
let refused = false;
vi.mock("../lib/syncRefused", () => ({ isSyncRefused: () => refused }));
vi.mock("../lib/signOutBackup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/signOutBackup")>()),
  isBehind: (u: string, d: LocalFinancials) => behind(u, d),
  backUpForSignOut: (u: string, e: string, d: LocalFinancials) => backUp(u, e, d),
}));

import { useSignOut, type SignOutOptions } from "./useSignOut";
import { ThemeProvider } from "../contexts/ThemeContext";
import { DEFAULT_DATA } from "../lib/localData";

const S1 = "Backing up your last changes before you sign out.";
const S3 = "Your last changes couldn't be backed up. They stay only on this device until you sign in here again.";
const S6 = "If you sign out now, your last changes stay only on this device until you sign in here again.";
const S7 = "Your last changes are backed up.";
const S8 = "Your last changes couldn't be backed up: the server didn't accept this device's password, which may have been changed on another device. They stay only on this device until you sign in here with the new password.";
const DATA = { ...DEFAULT_DATA, income: 3000 } as LocalFinancials;
const hold = vi.fn(), release = vi.fn<(landed: () => boolean) => void>(), backedUp = vi.fn(), onRefused = vi.fn();

// Back (TODO 146's stand-in for the browser's CloseWatcher).
let watching: { destroy(): void; onclose: (() => void) | null }[] = [];
class FakeCloseWatcher { onclose: (() => void) | null = null; constructor() { watching.push(this); } destroy() { watching = watching.filter((w) => w !== this); } }
const back = () => { const w = watching[watching.length - 1]; if (!w) return false; act(() => { w.destroy(); w.onclose?.(); }); return true; };

beforeEach(() => {
  vi.useFakeTimers();
  signOut.mockReset(); ROUTER.push.mockReset(); behind.mockReset(); backUp.mockReset(); hold.mockReset(); release.mockReset(); backedUp.mockReset(); onRefused.mockReset();
  behind.mockResolvedValue(true); refused = false;
  watching = []; (globalThis as { CloseWatcher?: unknown }).CloseWatcher = FakeCloseWatcher;
});
afterEach(() => { cleanup(); delete (globalThis as { CloseWatcher?: unknown }).CloseWatcher; vi.useRealTimers(); });

function Page(o: Partial<SignOutOptions>) {
  const { signOut: go, dialog } = useSignOut({ session: { userId: "u1", email: "u1@example.invalid" }, copy: () => DATA, hold, release, backedUp, onRefused, ...o } as SignOutOptions);
  return <ThemeProvider><button onClick={go}>Sign out</button>{dialog}</ThemeProvider>;
}
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function ask(o: Partial<SignOutOptions> = {}) {
  const view = render(<Page {...o} />);
  screen.getByText("Sign out").focus();
  fireEvent.click(screen.getByText("Sign out"));
  await settle();
  return view;
}
/** Uploads that answer when told to. */
function uploads() {
  const answer: ((o: BackUpOutcome) => void)[] = [];
  backUp.mockImplementation(() => new Promise((r) => { answer.push(r); }));
  return async (n: number, o: BackUpOutcome) => { await act(async () => { answer[n](o); await vi.advanceTimersByTimeAsync(0); }); };
}
const dialog = () => screen.queryByRole("dialog");
const out = () => signOut.mock.calls.length;
const button = (name: string) => screen.getByRole("button", { name });
/** A button in the dialog (B-S7's "Sign out" shares its name with the page's). */
const inDialog = (name: string) => within(dialog()!).getByRole("button", { name });
const buttons = () => within(dialog()!).getAllByRole("button").map((b) => b.textContent);
const styleOf = (name: string) => inDialog(name).getAttribute("style");
const expectIn = () => { expect(out()).toBe(0); expect(ROUTER.push).not.toHaveBeenCalled(); };
const expectOut = () => { expect(out()).toBe(1); expect(ROUTER.push.mock.calls).toEqual([["/sign-in"]]); };

describe("nothing to back up: out at once, as before", () => {
  it("not behind", async () => {
    behind.mockResolvedValue(false);
    await ask();
    expectOut();
    expect(dialog()).toBeNull();
    expect(backUp).not.toHaveBeenCalled();
    expect(behind.mock.calls).toEqual([["u1", DATA]]);
  });
  it("switches the phone app's fingerprint unlock off (app plan item 3), and only once signed out", async () => {
    forgetUnlock.mockReset();
    behind.mockResolvedValue(false);
    await ask();
    expectOut();
    expect(forgetUnlock).toHaveBeenCalledTimes(1);
  });
  it("removes the phone app's scheduled reminders (app plan item 4): their names stay off a signed-out phone", async () => {
    clearReminders.mockClear();
    behind.mockResolvedValue(false);
    await ask();
    expectOut();
    expect(clearReminders).toHaveBeenCalledTimes(1);
  });
  it.each([
    ["no session", { session: null }],
    ["no copy here", { copy: () => null }],
    ["a copy that can't be opened", { copy: async () => { throw new Error("DECRYPT_FAILED"); } }],
    ["this page has stopped backing up", { stopped: () => true, owes: () => true }],
  ] as [string, Partial<SignOutOptions>][])("%s", async (_, o) => {
    await ask(o);
    expectOut();
    expect(dialog()).toBeNull();
    expect(backUp).not.toHaveBeenCalled();
  });
  it("pressed twice: once", async () => {
    behind.mockResolvedValue(false);
    render(<Page />);
    fireEvent.click(screen.getByText("Sign out"));
    fireEvent.click(screen.getByText("Sign out"));
    await settle();
    expectOut();
  });
});

describe("behind", () => {
  it("at once: B-S1, with Sign out now and B-S6 under it; nothing else to press, and still signed in", async () => {
    uploads();
    await ask();
    expect(screen.getByRole("dialog", { name: S1 })).toBe(dialog());
    expect(dialog()!.getAttribute("aria-modal")).toBe("true");
    expect(screen.getAllByRole("button", { hidden: false }).filter((b) => dialog()!.contains(b)).map((b) => b.textContent)).toEqual(["Sign out now"]);
    expect(button("Sign out now").getAttribute("aria-describedby")).toBe(screen.getByText(S6).id);
    expect(document.activeElement).toBe(dialog());
    expect(dialog()!.closest(".fixed")).not.toBeNull();
    expect(backUp.mock.calls).toEqual([["u1", "u1@example.invalid", DATA]]);
    expectIn();
  });

  it("the upload lands: out by itself, after it", async () => {
    const answer = uploads();
    await ask();
    await pass(9_000);
    expectIn();
    await answer(0, "done");
    expectOut();
  });

  it("the page's own debt counts too, when the fingerprints don't show it", async () => {
    uploads();
    behind.mockResolvedValue(false);
    await ask({ owes: () => true });
    expect(dialog()).not.toBeNull();
    expectIn();
  });

  it("what the page owes is asked before it's held (holding clears its timer)", async () => {
    uploads();
    behind.mockResolvedValue(false);
    let pending = true;
    await ask({ owes: () => pending, hold: () => { pending = false; } });
    expect(dialog()).not.toBeNull();
  });

  it("pressed twice before the dialog: held once, and what the page owed isn't forgotten", async () => {
    uploads();
    behind.mockResolvedValue(false);
    let pending = true;
    const onHold = vi.fn(() => { pending = false; });
    render(<Page owes={() => pending} hold={onHold} />);
    fireEvent.click(screen.getByText("Sign out"));
    fireEvent.click(screen.getByText("Sign out"));
    await settle();
    expect(onHold).toHaveBeenCalledTimes(1);
    expect(dialog()).not.toBeNull();
    expect(backUp).toHaveBeenCalledTimes(1);
    expectIn();
  });

  it("a comparison that fails: the upload is made", async () => {
    uploads();
    behind.mockRejectedValue(new Error("x"));
    await ask();
    expect(dialog()).not.toBeNull();
    expect(backUp).toHaveBeenCalledTimes(1);
  });

  it("the page is held from the press, and let go only by staying", async () => {
    const answer = uploads();
    await ask();
    expect(hold).toHaveBeenCalledTimes(1);
    await answer(0, "done");
    expect(release).not.toHaveBeenCalled();
  });
});

describe("the timing", () => {
  it("the first try times out: a second starts by itself, and the dialog doesn't change", async () => {
    const answer = uploads();
    await ask();
    await answer(0, "timeout");
    expect(backUp).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("dialog", { name: S1 })).toBeTruthy();
    await answer(1, "done");
    expectOut();
  });

  it("no answer at all: 15 s is the first try's, 30 s the second's, then B-S3", async () => {
    uploads();
    await ask();
    await pass(14_900);
    expect(backUp).toHaveBeenCalledTimes(1);
    await pass(200);
    expect(backUp).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("dialog", { name: S1 })).toBeTruthy();
    await pass(14_800);
    expect(screen.getByRole("dialog", { name: S1 })).toBeTruthy();
    await pass(200);
    expect(screen.getByRole("dialog", { name: S3 })).toBeTruthy();
    expect(backUp).toHaveBeenCalledTimes(2);
    expectIn();
  });

  it("two timeouts: B-S3, with Try again, Sign out now and Stay signed in", async () => {
    const answer = uploads();
    await ask();
    await answer(0, "timeout");
    await answer(1, "timeout");
    expect(screen.getByRole("dialog", { name: S3 })).toBeTruthy();
    expect(screen.queryByText(S6)).toBeNull();
    expect(screen.getAllByRole("button").filter((b) => dialog()!.contains(b)).map((b) => b.textContent)).toEqual(["Try again", "Sign out now", "Stay signed in"]);
    expect(screen.getByText(S3).getAttribute("role")).toBe("status");
    expectIn();
  });

  it("a try that fails outright: B-S3 at once, with no retry; the second try's failure too", async () => {
    const answer = uploads();
    await ask();
    await answer(0, "failed");
    expect(screen.getByRole("dialog", { name: S3 })).toBeTruthy();
    expect(backUp).toHaveBeenCalledTimes(1);
    cleanup();
    backUp.mockClear();
    const again = uploads();
    await ask();
    await again(0, "timeout");
    await again(1, "failed");
    expect(screen.getByRole("dialog", { name: S3 })).toBeTruthy();
    expect(backUp).toHaveBeenCalledTimes(2);
  });

  it("the first try lands late, while the second is under way: out, once", async () => {
    const answer = uploads();
    await ask();
    await pass(15_100);
    expect(backUp).toHaveBeenCalledTimes(2);
    await answer(0, "done");
    expectOut();
    await answer(1, "done");
    expectOut();
  });

  it("the first try fails late, while the second is under way: the second decides", async () => {
    const answer = uploads();
    await ask();
    await pass(15_100);
    await answer(0, "failed");
    expect(screen.getByRole("dialog", { name: S1 })).toBeTruthy();
    await answer(1, "done");
    expectOut();
  });

  // TODO 149 (F1): it doesn't sign out under the person's finger, and B-S3 isn't left saying something untrue: B-S7.
  it("a try that lands after B-S3 doesn't sign out under the person's finger: B-S7, and its Sign out goes with no upload", async () => {
    const answer = uploads();
    await ask();
    await pass(30_200);
    expect(screen.getByRole("dialog", { name: S3 })).toBeTruthy();
    await answer(1, "done");
    expectIn();
    expect(screen.getByRole("dialog", { name: S7 })).toBeTruthy();
    fireEvent.click(inDialog("Sign out"));
    expectOut();
    expect(backUp).toHaveBeenCalledTimes(2);
  });

  it("a try that says it timed out before its 15 seconds leaves no clock behind it: only the second's runs", async () => {
    const answer = uploads();
    await ask();
    await pass(3_000);
    await answer(0, "timeout");
    expect(vi.getTimerCount()).toBe(1);
    await pass(14_900);
    expect(screen.getByRole("dialog", { name: S1 })).toBeTruthy();
  });

  it("no timer is left when a try answers, and none after the page goes", async () => {
    const answer = uploads();
    const view = await ask();
    await answer(0, "failed");
    expect(vi.getTimerCount()).toBe(0);
    fireEvent.click(button("Try again"));
    await settle();
    expect(vi.getTimerCount()).toBe(1);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
    await answer(1, "done");
    expectIn();
  });
});

describe("Try again", () => {
  it("goes back to B-S1 and uploads the copy there is now, with its own automatic retry", async () => {
    const answer = uploads();
    let now = DATA;
    await ask({ copy: () => now });
    await answer(0, "failed");
    now = { ...DATA, income: 3100 };
    button("Try again").focus(); // as a tap or a key leaves it
    fireEvent.click(button("Try again"));
    expect(screen.getByRole("dialog", { name: S1 })).toBeTruthy();
    await settle();
    expect(backUp.mock.calls[1][2]).toBe(now);
    expect(document.activeElement).toBe(dialog()); // the button pressed is gone
    await answer(1, "timeout");
    expect(backUp).toHaveBeenCalledTimes(3);
    await answer(2, "timeout");
    expect(screen.getByRole("dialog", { name: S3 })).toBeTruthy();
    fireEvent.click(button("Try again"));
    await settle();
    await answer(3, "done");
    expectOut();
  });

  it("still uploads what the page owed, when the fingerprints don't show it", async () => {
    const answer = uploads();
    behind.mockResolvedValue(false);
    await ask({ owes: () => true });
    await answer(0, "failed");
    fireEvent.click(button("Try again"));
    await settle();
    expect(backUp).toHaveBeenCalledTimes(2);
    expectIn();
  });

  it("backed up meanwhile another way: out at once", async () => {
    const answer = uploads();
    await ask();
    await answer(0, "failed");
    behind.mockResolvedValue(false);
    fireEvent.click(button("Try again"));
    await settle();
    expectOut();
    expect(backUp).toHaveBeenCalledTimes(1);
  });

  // TODO 149 (F3): was B-S3 again; the refusal is said, and there's no "Try again" that can't work.
  it("refused credentials found meanwhile another way: B-S8, with no request", async () => {
    const answer = uploads();
    await ask();
    refused = true;
    await answer(0, "failed");
    fireEvent.click(button("Try again"));
    await settle();
    expect(screen.getByRole("dialog", { name: S8 })).toBeTruthy();
    expect(buttons()).toEqual(["Sign out now", "Stay signed in"]);
    expect(backUp).toHaveBeenCalledTimes(1);
    expectIn();
  });
});

describe("the ways out, at every stage", () => {
  const STAGES: [string, (answer: ReturnType<typeof uploads>) => Promise<void>][] = [
    ["the first try", async () => {}],
    ["the second try", async (answer) => { await answer(0, "timeout"); }],
    ["B-S3", async (answer) => { await answer(0, "failed"); }],
  ];
  for (const [stage, reach] of STAGES) {
    it(`Sign out now, during ${stage}: out at once, and what answers later does nothing`, async () => {
      const answer = uploads();
      await ask();
      await reach(answer);
      fireEvent.click(button("Sign out now"));
      expectOut();
      fireEvent.click(button("Sign out now"));
      expectOut();
      if (stage !== "B-S3") await answer(backUp.mock.calls.length - 1, "done");
      await pass(60_000);
      expectOut();
      expect(release).not.toHaveBeenCalled();
    });

    for (const [how, close] of [
      ["Escape", () => fireEvent.keyDown(document, { key: "Escape" })],
      ["a tap outside", () => fireEvent.click(dialog()!.closest(".fixed")!)],
      ["Back", () => expect(back()).toBe(true)],
    ] as [string, () => void][]) {
      it(`${how}, during ${stage}: stays signed in; what lands later doesn't sign out, and nothing more is tried`, async () => {
        const answer = uploads();
        await ask();
        await reach(answer);
        const tries = backUp.mock.calls.length;
        close();
        expect(dialog()).toBeNull();
        expect(release).toHaveBeenCalledTimes(1);
        expect(document.activeElement).toBe(screen.getByText("Sign out"));
        if (stage !== "B-S3") await answer(tries - 1, "done");
        await pass(60_000);
        expectIn();
        expect(backUp).toHaveBeenCalledTimes(tries);
        expect(dialog()).toBeNull();
        expect(watching).toHaveLength(0);
        expect(vi.getTimerCount()).toBe(0);
      });
    }
  }

  it("Stay signed in: the same, and signing out can be asked again", async () => {
    const answer = uploads();
    await ask();
    await answer(0, "failed");
    fireEvent.click(button("Stay signed in"));
    expect(dialog()).toBeNull();
    expect(release).toHaveBeenCalledTimes(1);
    expectIn();
    fireEvent.click(screen.getByText("Sign out"));
    await settle();
    expect(screen.getByRole("dialog", { name: S1 })).toBeTruthy();
    expect(hold).toHaveBeenCalledTimes(2);
    await answer(1, "done");
    expectOut();
  });

  it("a tap inside does nothing", async () => {
    uploads();
    await ask();
    fireEvent.click(dialog()!);
    fireEvent.click(screen.getByText(S1));
    expect(dialog()).not.toBeNull();
    expectIn();
  });

  it("the page is gone before the comparison answers: nothing happens", async () => {
    let answer: (b: boolean) => void = () => {};
    behind.mockImplementation(() => new Promise((r) => { answer = r; }));
    render(<Page />);
    fireEvent.click(screen.getByText("Sign out"));
    await settle();
    cleanup();
    await act(async () => { answer(false); await vi.advanceTimersByTimeAsync(0); });
    expectIn();
  });
});

describe("TODO 149 (F1): an upload of this sign-out that lands after B-S3", () => {
  /** B-S3 with both tries still out (two timeouts). */
  async function atB3() {
    const answer = uploads();
    await ask();
    await pass(30_200);
    expect(screen.getByRole("dialog", { name: S3 })).toBeTruthy();
    return answer;
  }

  it("B-S7, with Sign out as the main button and Stay signed in; no Try again or B-S3; not signed out by itself", async () => {
    const answer = await atB3();
    const main = styleOf("Try again"), other = styleOf("Stay signed in");
    await answer(1, "done");
    expect(screen.getByRole("dialog", { name: S7 })).toBe(dialog());
    expect(screen.queryByText(S3)).toBeNull();
    expect(buttons()).toEqual(["Sign out", "Stay signed in"]);
    expect(styleOf("Sign out")).toBe(main);
    expect(styleOf("Stay signed in")).toBe(other);
    expect(screen.getByText(S7).getAttribute("role")).toBe("status");
    await pass(60_000);
    expectIn();
    expect(backUp).toHaveBeenCalledTimes(2);
  });

  it("Sign out goes, once, with no further upload", async () => {
    const answer = await atB3();
    await answer(1, "done");
    fireEvent.click(inDialog("Sign out"));
    expectOut();
    fireEvent.click(inDialog("Sign out"));
    await answer(0, "done");
    await pass(60_000);
    expectOut();
    expect(backUp).toHaveBeenCalledTimes(2);
    expect(release).not.toHaveBeenCalled();
  });

  for (const [how, close] of [
    ["Stay signed in", () => fireEvent.click(inDialog("Stay signed in"))],
    ["Escape", () => fireEvent.keyDown(document, { key: "Escape" })],
    ["a tap outside", () => fireEvent.click(dialog()!.closest(".fixed")!)],
    ["Back", () => expect(back()).toBe(true)],
  ] as [string, () => void][]) {
    it(`${how}: stays signed in, and nothing more is uploaded (the page is told it landed)`, async () => {
      const answer = await atB3();
      await answer(1, "done");
      expect(screen.getByRole("dialog", { name: S7 })).toBeTruthy();
      close();
      expect(dialog()).toBeNull();
      expect(release).toHaveBeenCalledTimes(1);
      expect(release.mock.calls[0][0]()).toBe(true);
      await answer(0, "done");
      await pass(60_000);
      expectIn();
      expect(backUp).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    });
  }

  it("after a first try whose 15 s ran out and a second that failed outright, the first lands: B-S7", async () => {
    const answer = uploads();
    await ask();
    await pass(15_100);
    await answer(1, "failed");
    expect(screen.getByRole("dialog", { name: S3 })).toBeTruthy();
    await answer(0, "done");
    expect(screen.getByRole("dialog", { name: S7 })).toBeTruthy();
    expectIn();
  });

  it("the focus: on Try again when it lands, to the dialog; on Sign out now, it stays on that button, now Sign out", async () => {
    let answer = await atB3();
    inDialog("Try again").focus();
    await answer(1, "done");
    expect(document.activeElement).toBe(dialog());
    cleanup(); backUp.mockReset();
    answer = await atB3();
    const now = inDialog("Sign out now");
    now.focus();
    await answer(1, "done");
    expect(document.activeElement).toBe(now);
    expect(now.textContent).toBe("Sign out");
  });
});

describe("TODO 149 (B): during Try again, an earlier try of this sign-out", () => {
  async function tryingAgain() {
    const answer = uploads();
    await ask();
    await pass(30_200);
    fireEvent.click(button("Try again"));
    await settle();
    expect(screen.getByRole("dialog", { name: S1 })).toBeTruthy();
    expect(backUp).toHaveBeenCalledTimes(3);
    return answer;
  }

  it("lands: out, once", async () => {
    const answer = await tryingAgain();
    await answer(0, "done");
    expectOut();
    await answer(2, "done");
    expectOut();
  });

  it("lands, then the new try fails: out, and never B-S3", async () => {
    const answer = await tryingAgain();
    await answer(1, "done");
    expectOut();
    await answer(2, "failed");
    expect(screen.queryByText(S3)).toBeNull();
    expectOut();
  });
});

it("TODO 149 (A): stay, sign out again: the older sign-out's upload landing changes nothing, and Try again uploads", async () => {
  const answer = uploads();
  let now = DATA;
  await ask({ copy: () => now });
  await pass(30_200); // B-S3, the first sign-out's two tries still out
  fireEvent.click(button("Stay signed in"));
  now = { ...DATA, income: 3100 }; // a change after staying
  fireEvent.click(screen.getByText("Sign out"));
  await settle();
  expect(backUp).toHaveBeenCalledTimes(3);
  await answer(2, "failed");
  expect(screen.getByRole("dialog", { name: S3 })).toBeTruthy();
  await answer(0, "done");
  expect(screen.getByRole("dialog", { name: S3 })).toBeTruthy();
  expect(backedUp).not.toHaveBeenCalled();
  fireEvent.click(button("Try again"));
  await settle();
  expect(backUp).toHaveBeenCalledTimes(4);
  expect(backUp.mock.calls[3][2]).toBe(now);
  expectIn();
});

describe("TODO 149 (C): the person kept their backup when asked (declined): nothing left to upload, but nothing backed up", () => {
  it("during B-S1: out, as before", async () => {
    const answer = uploads();
    await ask();
    await answer(0, "declined");
    expectOut();
    expect(backUp).toHaveBeenCalledTimes(1);
  });

  it("late, after B-S3: B-S3 stays, and Try again goes at once", async () => {
    const answer = uploads();
    await ask();
    await pass(30_200);
    await answer(1, "declined");
    expect(screen.getByRole("dialog", { name: S3 })).toBeTruthy();
    expectIn();
    fireEvent.click(button("Try again"));
    await settle();
    expectOut();
    expect(backUp).toHaveBeenCalledTimes(2);
  });

  it("after staying: the page uploads no second copy, and is told", async () => {
    const answer = uploads();
    await ask();
    await pass(30_200);
    fireEvent.click(button("Stay signed in"));
    await answer(1, "declined");
    expect(release.mock.calls[0][0]()).toBe(true);
    expect(backedUp.mock.calls).toEqual([[DATA]]);
  });
});

describe("TODO 149 (D): the page is told when this sign-out's upload lands, with the copy it carried", () => {
  it("landing just after staying: told, and the page's release hears it landed", async () => {
    const answer = uploads();
    await ask();
    await pass(30_200);
    fireEvent.click(button("Stay signed in"));
    expect(release.mock.calls[0][0]()).toBe(false);
    expect(backedUp).not.toHaveBeenCalled();
    await answer(1, "done");
    expect(backedUp.mock.calls).toEqual([[DATA]]);
    expect(release.mock.calls[0][0]()).toBe(true);
    expectIn();
  });

  it("at B-S7: told", async () => {
    const answer = uploads();
    await ask();
    await pass(30_200);
    await answer(0, "done");
    expect(backedUp.mock.calls).toEqual([[DATA]]);
  });

  it("a try that fails, times out or is refused: not told", async () => {
    const answer = uploads();
    await ask();
    await answer(0, "timeout");
    await answer(1, "failed");
    fireEvent.click(button("Stay signed in"));
    await pass(60_000);
    expect(backedUp).not.toHaveBeenCalled();
    cleanup();
    const again = uploads();
    await ask();
    await again(0, "refused");
    expect(backedUp).not.toHaveBeenCalled();
  });
});

describe("TODO 149 (F2, F3): the server refused this device's password", () => {
  it("found before, something not backed up: B-S8 at once, with no Backing up and no request", async () => {
    refused = true;
    uploads();
    await ask();
    expect(screen.getByRole("dialog", { name: S8 })).toBe(dialog());
    expect(buttons()).toEqual(["Sign out now", "Stay signed in"]);
    expect(styleOf("Sign out now")).not.toBe(styleOf("Stay signed in"));
    expect(screen.queryByText(S6)).toBeNull();
    expect(screen.getByText(S8).getAttribute("role")).toBe("status");
    expect(backUp).not.toHaveBeenCalled();
    expect(hold).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(dialog());
    await pass(60_000);
    expect(backUp).not.toHaveBeenCalled();
    expectIn();
  });

  it("found before by the page itself (its own stop, which storage may not have kept): the same", async () => {
    uploads();
    await ask({ refused: () => true } as Partial<SignOutOptions>);
    expect(screen.getByRole("dialog", { name: S8 })).toBeTruthy();
    expect(backUp).not.toHaveBeenCalled();
  });

  it("found before, nothing differs from the last backup: out at once, as before", async () => {
    refused = true;
    behind.mockResolvedValue(false);
    await ask();
    expectOut();
    expect(dialog()).toBeNull();
  });

  it("found before, with backup stopped another way (a copy from newer code): out at once", async () => {
    refused = true;
    await ask({ stopped: () => true, owes: () => true });
    expectOut();
    expect(dialog()).toBeNull();
  });

  it("Sign out now goes, with no request", async () => {
    refused = true;
    uploads();
    await ask();
    fireEvent.click(inDialog("Sign out now"));
    expectOut();
    expect(backUp).not.toHaveBeenCalled();
  });

  for (const [how, close] of [
    ["Stay signed in", () => fireEvent.click(inDialog("Stay signed in"))],
    ["Escape", () => fireEvent.keyDown(document, { key: "Escape" })],
    ["a tap outside", () => fireEvent.click(dialog()!.closest(".fixed")!)],
    ["Back", () => expect(back()).toBe(true)],
  ] as [string, () => void][]) {
    it(`${how}: stays signed in, with no request`, async () => {
      refused = true;
      uploads();
      await ask();
      close();
      expect(dialog()).toBeNull();
      expect(release).toHaveBeenCalledTimes(1);
      await pass(60_000);
      expectIn();
      expect(backUp).not.toHaveBeenCalled();
    });
  }

  it("found by this sign-out: B-S8 in place of B-S3, at once, with no second try: one request in all; the page is told", async () => {
    const answer = uploads();
    await ask();
    const other = styleOf("Sign out now");
    await answer(0, "refused");
    expect(screen.getByRole("dialog", { name: S8 })).toBeTruthy();
    expect(buttons()).toEqual(["Sign out now", "Stay signed in"]);
    expect(styleOf("Sign out now")).not.toBe(other);
    expect(styleOf("Stay signed in")).toBe(other);
    expect(onRefused).toHaveBeenCalledTimes(1);
    await pass(60_000);
    expect(backUp).toHaveBeenCalledTimes(1);
    expectIn();
  });

  it("found by this sign-out, Stay, then Sign out again: B-S8 again with no request, even where storage didn't keep the mark", async () => {
    const answer = uploads();
    await ask();
    await answer(0, "refused");
    fireEvent.click(inDialog("Stay signed in"));
    fireEvent.click(screen.getByText("Sign out"));
    await settle();
    expect(screen.getByRole("dialog", { name: S8 })).toBeTruthy();
    expect(backUp).toHaveBeenCalledTimes(1);
    expectIn();
  });

  it("late, after B-S3: B-S8 in place of B-S3, and the focus that was on Try again goes to the dialog", async () => {
    const answer = uploads();
    await ask();
    await pass(30_200);
    inDialog("Try again").focus();
    await answer(1, "refused");
    expect(screen.getByRole("dialog", { name: S8 })).toBeTruthy();
    expect(buttons()).toEqual(["Sign out now", "Stay signed in"]);
    expect(document.activeElement).toBe(dialog());
    expectIn();
  });
});
