// TODO 136 (owner, session 69's follow-ups, P3): the shared setup prints how many timers it cancelled per file, so a new
// leak stays visible in CI output now that none can fail a leg. What is counted, and the line itself.
import { describe, it, expect, afterEach } from "vitest";
import { promisify } from "node:util";
import { trackTimers } from "./vitest.timers";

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
    expect(t.report("a.test.ts")).toBe("[timers] a.test.ts: cancelled 2 timers left running (2 of 1 s or more)");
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
    expect(t.report("app/page.x.test.tsx")).toBe("[timers] app/page.x.test.tsx: cancelled 4 timers left running (2 of 1 s or more)");
  });

  it("one timer reads as one", () => {
    const { g, t } = track();
    g.setTimeout(() => {}, 10);
    t.cancelLeftovers();
    expect(t.report("a.test.ts")).toBe("[timers] a.test.ts: cancelled 1 timer left running (0 of 1 s or more)");
  });

  it("a file that leaves nothing prints nothing: fired and cleared timers aren't counted", async () => {
    const { g, t } = track();
    g.setTimeout(() => {}, 1);
    g.clearTimeout(g.setTimeout(() => {}, 5000));
    await wait(30);
    t.cancelLeftovers();
    expect(t.report("a.test.ts")).toBeNull();
  });
});
