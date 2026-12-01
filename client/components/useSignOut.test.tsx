// TODO 142 (AUDIT 2.4.190; plan B, owner-approved): one function behind both sign-out buttons. Not behind its last backup:
// out at once. Behind: a dialog, the upload, then out. The first try that times out (15 s) is retried once by itself; a
// second timeout, or any try that fails outright, says so (B-S3). "Sign out now" is there throughout. "Stay signed in",
// Escape, a tap outside and Back keep the person in.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import type { LocalFinancials } from "../lib/localData";
import type { BackUpOutcome } from "../lib/signOutBackup";

const ROUTER = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
const signOut = vi.fn();
vi.mock("../lib/auth", () => ({ signOut: () => signOut() }));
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
const DATA = { ...DEFAULT_DATA, income: 3000 } as LocalFinancials;
const hold = vi.fn(), release = vi.fn();

// Back (TODO 146's stand-in for the browser's CloseWatcher).
let watching: { destroy(): void; onclose: (() => void) | null }[] = [];
class FakeCloseWatcher { onclose: (() => void) | null = null; constructor() { watching.push(this); } destroy() { watching = watching.filter((w) => w !== this); } }
const back = () => { const w = watching[watching.length - 1]; if (!w) return false; act(() => { w.destroy(); w.onclose?.(); }); return true; };

beforeEach(() => {
  vi.useFakeTimers();
  signOut.mockReset(); ROUTER.push.mockReset(); behind.mockReset(); backUp.mockReset(); hold.mockReset(); release.mockReset();
  behind.mockResolvedValue(true); refused = false;
  watching = []; (globalThis as { CloseWatcher?: unknown }).CloseWatcher = FakeCloseWatcher;
});
afterEach(() => { cleanup(); delete (globalThis as { CloseWatcher?: unknown }).CloseWatcher; vi.useRealTimers(); });

function Page(o: Partial<SignOutOptions>) {
  const { signOut: go, dialog } = useSignOut({ session: { userId: "u1", email: "u1@example.invalid" }, copy: () => DATA, hold, release, ...o });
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

  it("a try that lands after B-S3 doesn't sign out under the person's finger; Try again then goes at once", async () => {
    const answer = uploads();
    await ask();
    await pass(30_200);
    expect(screen.getByRole("dialog", { name: S3 })).toBeTruthy();
    await answer(1, "done");
    expectIn();
    expect(screen.getByRole("dialog", { name: S3 })).toBeTruthy();
    fireEvent.click(button("Try again"));
    await settle();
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

  it("refused credentials: B-S3 again, with no request", async () => {
    const answer = uploads();
    await ask();
    refused = true;
    await answer(0, "failed");
    behind.mockResolvedValue(false); // as isBehind answers once refused
    fireEvent.click(button("Try again"));
    await settle();
    expect(screen.getByRole("dialog", { name: S3 })).toBeTruthy();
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
