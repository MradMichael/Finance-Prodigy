// TODO 136 (owner, session 69's follow-ups, P3): the shared setup prints how many timers it cancelled per file, so a new
// leak stays visible in CI output now that none can fail a leg. What is counted, and the line itself.
import { describe, it, expect, afterEach } from "vitest";
import { promisify } from "node:util";
import { trackTimers, apartOf } from "./vitest.timers";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Its own pair of timer functions, so the file's real ones aren't touched. */
const globals = () => ({ setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout });
const open: { cancelLeftovers(): void }[] = [];
const track = (g = globals()) => { const t = trackTimers(g); open.push(t); return { g, t }; };
afterEach(() => { open.splice(0).forEach((t) => t.cancelLeftovers()); });

describe("what is cancelled", () => {
  it("every timer still running, and only those", async () => {
    const { g, t } = track();
    const fired: string[] = [];
    g.setTimeout(() => fired.push("done"), 5);
    await wait(30);
    g.setTimeout(() => fired.push("left"), 40);
    const c = g.setTimeout(() => fired.push("cleared"), 40);
    g.clearTimeout(c);
    t.cancelLeftovers();
    await wait(90);
    expect(fired).toEqual(["done"]);
  });

  it("a timer armed after a cancel round is cancelled and counted too", () => {
    const { g, t } = track();
    g.setTimeout(() => {}, 5000);
    t.cancelLeftovers();
    g.setTimeout(() => {}, 5000);
    t.cancelLeftovers();
    expect(t.report("a.test.ts")).toEqual(["[timers] a.test.ts: cancelled 2 timers left running (2 of 1 s or more)"]);
  });

  it("clearing nothing is harmless, and setTimeout keeps its promise form", async () => {
    const { g } = track();
    expect(() => g.clearTimeout(undefined)).not.toThrow();
    await expect(promisify(g.setTimeout)(5, "x")).resolves.toBe("x");
  });
});

describe("the line", () => {
  it("counts all of them, and those of a second or more", () => {
    const { g, t } = track();
    g.setTimeout(() => {}, 999);
    g.setTimeout(() => {}, 1000);
    g.setTimeout(() => {}, 2500);
    g.setTimeout(() => {});
    t.cancelLeftovers();
    expect(t.report("app/page.x.test.tsx")).toEqual(["[timers] app/page.x.test.tsx: cancelled 4 timers left running (2 of 1 s or more)"]);
  });

  it("one timer reads as one", () => {
    const { g, t } = track();
    g.setTimeout(() => {}, 10);
    t.cancelLeftovers();
    expect(t.report("a.test.ts")).toEqual(["[timers] a.test.ts: cancelled 1 timer left running (0 of 1 s or more)"]);
  });

  it("a file that leaves nothing prints nothing: fired and cleared timers aren't counted", async () => {
    const { g, t } = track();
    g.setTimeout(() => {}, 1);
    g.clearTimeout(g.setTimeout(() => {}, 5000));
    await wait(30);
    t.cancelLeftovers();
    expect(t.report("a.test.ts")).toEqual([]);
  });
});

// The owner's rule (2026-11-29): the entry form's toast (My Finances' "Logged ..." message, 4 s) is left by every test that
// saves an entry there, so it is reported on its own line and kept out of the watched number: only real leaks move that.
describe("the entry form's toast, on its own line", () => {
  // A stand-in with the toast's own name and file, as the stack of the real one reads (the real one is below).
  const at = (frame: string) => "toast" === apartOf(["Error", "    at set (C:/x/client/vitest.timers.ts:20:5)", `    at ${frame}`, "    at commitTransaction (C:/x/client/components/inputpanel/EntrySection.tsx:200:5)"].join("\n"));
  it("is the panel's showToast, and nothing else in the panel or with the name elsewhere", () => {
    expect(at("showToast (C:/x/client/components/InputPanel.tsx:121:30)")).toBe(true);
    expect(at("showToast (C:\\x\\client\\components\\InputPanel.tsx:121:30)")).toBe(true);
    expect(at("showToast (file:///home/runner/work/client/components/InputPanel.tsx:121:30)")).toBe(true);
    expect(at("logAgain (C:/x/client/components/InputPanel.tsx:204:5)")).toBe(false);
    expect(at("showToast (C:/x/client/components/screens/GoalsScreen.tsx:127:5)")).toBe(false);
  });

  it("from the real panel: an entry saved leaves the toast on its own line, and only that", async () => {
    const real = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
    const t = trackTimers(globalThis);
    try {
      const { createElement } = await import("react");
      const { render, screen, fireEvent, cleanup } = await import("@testing-library/react");
      const { default: InputPanel } = await import("./components/InputPanel");
      const { computeDashboard } = await import("./lib/computeDashboard");
      const { DEFAULT_DATA } = await import("./lib/localData");
      const d = { ...DEFAULT_DATA, income: 3000, transactions: [] } as typeof DEFAULT_DATA;
      render(createElement(InputPanel, { financials: d, dashData: computeDashboard(d), onChange: () => {}, onEdit: () => {}, onPay: () => {} }));
      fireEvent.change(document.getElementById("tx-amount")!, { target: { value: "5" } });
      fireEvent.click(screen.getByRole("button", { name: /\+ Add entry/ }));
      cleanup();
      t.cancelLeftovers();
      const lines = t.report("a.test.ts");
      expect(lines.filter((l) => l.startsWith("[timers: toast]"))).toEqual(["[timers: toast] a.test.ts: the entry form's toast, 1 left running (not in the watched number)"]);
      expect(lines.filter((l) => l.startsWith("[timers]")).every((l) => l.endsWith("(0 of 1 s or more)"))).toBe(true);
    } finally {
      Object.assign(globalThis, real);
    }
  });

  it("counts them, next to a file's other timers", () => {
    const { g, t } = track();
    const toast = { showToast: () => g.setTimeout(() => {}, 4000) };
    const t2 = trackTimers(g, { apart: (stack) => (/at (Object\.)?showToast /.test(stack) ? "toast" : null) });
    open.push(t2);
    toast.showToast();
    toast.showToast();
    g.setTimeout(() => {}, 2500);
    t2.cancelLeftovers();
    expect(t2.report("a.test.ts")).toEqual([
      "[timers] a.test.ts: cancelled 1 timer left running (1 of 1 s or more)",
      "[timers: toast] a.test.ts: the entry form's toast, 2 left running (not in the watched number)",
    ]);
    t.cancelLeftovers();
  });

  it("it is cancelled like any other: reported apart, never left to fire", async () => {
    const g = globals();
    const t = trackTimers(g, { apart: () => "toast" });
    open.push(t);
    const fired: string[] = [];
    g.setTimeout(() => fired.push("toast"), 1000);
    t.cancelLeftovers();
    await wait(1100);
    expect(fired).toEqual([]);
    expect(t.report("a.test.ts")).toEqual(["[timers: toast] a.test.ts: the entry form's toast, 1 left running (not in the watched number)"]);
  });

  it("a short timer isn't looked up: only those of a second or more can be one of these", () => {
    const g = globals();
    let asked = 0;
    const t = trackTimers(g, { apart: () => { asked++; return "toast"; } });
    open.push(t);
    g.setTimeout(() => {}, 999);
    expect(asked).toBe(0);
    g.setTimeout(() => {}, 1000);
    expect(asked).toBe(1);
  });
});

// The owner's rule (2026-11-30): the dialog's root lines (TODO 144) stay a second after a close, when they said something.
// A test page torn down with a dialog open just after something was said leaves that second running, so it is reported on
// its own line too, like the toast.
describe("the dialog's root lines, on their own line", () => {
  const at = (frame: string) => apartOf(["Error", "    at set (C:/x/client/vitest.timers.ts:20:5)", "    at " + frame, "    at setTopDialog (C:/x/client/components/behindDialog.ts:190:17)"].join("\n"));
  it("are armed by behindDialog's closeLines, and by nothing else", () => {
    expect(at("closeLines (C:/x/client/components/behindDialog.ts:176:81)")).toBe("dialog");
    expect(at("closeLines (C:\\x\\client\\components\\behindDialog.ts:176:81)")).toBe("dialog");
    expect(at("closeLines (file:///home/runner/work/client/components/behindDialog.ts:176:81)")).toBe("dialog");
    expect(at("openLines (C:/x/client/components/behindDialog.ts:150:3)")).toBe(null);
    expect(at("closeLines (C:/x/client/components/EditDebtSheet.tsx:20:3)")).toBe(null);
    expect(at("closeLines (C:/x/client/components/behindDialog.tsx:20:3)")).toBe(null);
    expect(at("showToast (C:/x/client/components/InputPanel.tsx:121:30)")).toBe("toast");
  });

  /** A page with a real dialog (the app's hook) open over a status, torn down just after the status changed, or not. */
  async function dialogClosed(said: boolean) {
    const { createElement, useRef } = await import("react");
    const { render, cleanup } = await import("@testing-library/react");
    const { useDialogFocus } = await import("./components/useDialogFocus");
    function Dialog() {
      const ref = useRef<HTMLDivElement>(null);
      useDialogFocus(ref);
      return createElement("div", { ref, role: "dialog", "aria-modal": "true", "aria-label": "Test" });
    }
    render(createElement("div", null, createElement("p", { role: "status", id: "behind" }), createElement(Dialog)));
    if (said) document.getElementById("behind")!.textContent = "Saved";
    await wait(0);
    expect(document.querySelector("[data-dialog-says] p")?.textContent).toBe(said ? "Saved" : undefined);
    cleanup();
  }
  afterEach(() => { document.querySelectorAll("[data-dialog-says]").forEach((x) => x.remove()); });
  /** What that leaves running, as the file's lines (React's own timers are short: not a second or more, so not watched). */
  async function leftBy(said: boolean) {
    const real = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
    const t = trackTimers(globalThis);
    try {
      await dialogClosed(said);
      t.cancelLeftovers();
      return t.report("a.test.ts").filter((l) => !l.endsWith("(0 of 1 s or more)"));
    } finally {
      Object.assign(globalThis, real);
    }
  }

  it("from a real dialog, torn down just after something was said: on their own line, and only there", async () => {
    expect(await leftBy(true)).toEqual(["[timers: dialog] a.test.ts: the dialog's root lines, 1 left running (not in the watched number)"]);
  });

  it("a dialog torn down with nothing said leaves nothing", async () => {
    expect(await leftBy(false)).toEqual([]);
  });

  it("are counted next to the toast and the file's other timers, each kind on its own line", () => {
    const g = globals();
    const t = trackTimers(g, { apart: (stack) => (/at (Object\.)?showToast /.test(stack) ? "toast" : /at (Object\.)?closeLines /.test(stack) ? "dialog" : null) });
    open.push(t);
    const by = { showToast: () => g.setTimeout(() => {}, 4000), closeLines: () => g.setTimeout(() => {}, 1000) };
    by.closeLines();
    by.showToast();
    by.closeLines();
    g.setTimeout(() => {}, 2500);
    t.cancelLeftovers();
    by.closeLines();
    t.cancelLeftovers();
    expect(t.report("a.test.ts")).toEqual([
      "[timers] a.test.ts: cancelled 1 timer left running (1 of 1 s or more)",
      "[timers: toast] a.test.ts: the entry form's toast, 1 left running (not in the watched number)",
      "[timers: dialog] a.test.ts: the dialog's root lines, 3 left running (not in the watched number)",
    ]);
  });

  it("are cancelled like any other: reported apart, never left to fire", async () => {
    const g = globals();
    const t = trackTimers(g, { apart: () => "dialog" });
    open.push(t);
    const fired: string[] = [];
    g.setTimeout(() => fired.push("lines"), 1000);
    t.cancelLeftovers();
    await wait(1100);
    expect(fired).toEqual([]);
    expect(t.report("a.test.ts")).toEqual(["[timers: dialog] a.test.ts: the dialog's root lines, 1 left running (not in the watched number)"]);
  });
});
