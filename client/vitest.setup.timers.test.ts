// TODO 136 / AUDIT 2.4.184 (owner, session 69's follow-ups): a timer a test leaves running never fires in a later test,
// nor after the file. A page test that ended before the page's 2.5-second backup timer fired left it to the test
// environment's teardown, where it threw "window is not defined" and failed a CI leg whose tests had all passed. The
// shared setup cancels what each test leaves. These tests run under the real setup; nothing is mocked.
import { it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const fired: string[] = [];

it("a test arms timers and ends before they fire", () => {
  setTimeout(() => fired.push("short"), 60);
  setTimeout(() => fired.push("shorter"), 40);
  setTimeout(() => fired.push("long"), 1200);
  expect(fired).toEqual([]);
});

it("none of them fires in the next test", async () => {
  await new Promise((r) => setTimeout(r, 1500));
  expect(fired).toEqual([]);
});

it("a timer waited for in its own test still fires, and a cancelled one doesn't", async () => {
  const seen: string[] = [];
  setTimeout(() => seen.push("a"), 20);
  const b = setTimeout(() => seen.push("b"), 20);
  clearTimeout(b);
  await new Promise((r) => setTimeout(r, 80));
  expect(seen).toEqual(["a"]);
});

it("arguments reach the callback, and fake timers still work", async () => {
  const got = await new Promise((r) => setTimeout(r, 5, "real"));
  expect(got).toBe("real");
  vi.useFakeTimers();
  const faked: unknown[] = [];
  setTimeout((x: unknown) => faked.push(x), 5000, "fake");
  vi.advanceTimersByTime(5000);
  vi.useRealTimers();
  expect(faked).toEqual(["fake"]);
});

// The print itself can't be seen from inside the file that prints it (it comes after the last test), so its place in
// the setup is read from the source; what it says is tested in vitest.timers.test.ts.
it("the setup prints what it cancelled, once per file, after the last test", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "vitest.setup.ts"), "utf8").replace(/\r\n/g, "\n");
  expect(src).toMatch(/afterAll\(\(\) => \{[^}]*of timers\.report\([^}]*process\.stdout\.write\(/);
});
