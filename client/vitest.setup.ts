// jsdom's Crypto implements getRandomValues but not SubtleCrypto, so
// crypto.subtle is undefined by default under the jsdom test environment —
// patch it with Node's real WebCrypto implementation so client/lib/crypto.ts
// and client/lib/auth.ts (both PBKDF2/AES-GCM via crypto.subtle) work in tests
// exactly as they do in a real browser.
import { webcrypto } from "node:crypto";

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, "crypto", {
    value: webcrypto,
    configurable: true,
  });
}

// VER-05 (external audit, 2026-08-28): @testing-library/react added so
// component-level logic (previously untestable under Standing Rule 4 --
// AUD-01/AUD-02/AUD-09 all hit this exact gap) can get real, CI-run
// regression tests instead of relying on a one-off local Playwright check
// that proves a fix works today but provides no protection against it
// silently regressing later.
import "@testing-library/jest-dom/vitest";
// Encrypted server backup (docs/plans/encrypted-backup.md): the backup wrap keys use 600,000 PBKDF2 rounds; the
// suites that sign in many times use 1,000 so they stay quick. lib/backupKey.test.ts checks the real figure.
import { setBackupKdfIterationsForTests } from "./lib/backupKey";
setBackupKdfIterationsForTests(1_000);
// The strong token's 480,000 rounds likewise (docs/plans/stronger-passwords.md); lib/strong-token.test.ts checks the real figure.
import { setStrongTokenRoundsForTests, setPasswordRoundsForTests } from "./lib/crypto";
setStrongTokenRoundsForTests(1);
setPasswordRoundsForTests(1_000); // a device lock's; lib/device-lock.test.ts
import { afterEach, afterAll, expect } from "vitest";
import { cleanup } from "@testing-library/react";
import path from "node:path";
import { trackTimers } from "./vitest.timers";

// TODO 136 / AUDIT 2.4.184 (owner, session 69's follow-ups): a timer a test leaves running is cancelled after that test
// (after its unmount, below), so it can't fire in a later test or after the environment is gone. What was cancelled is
// printed, one line per file (the entry form's toast and the dialog's root lines on lines of their own), so a new leak stays visible in the output.
const timers = trackTimers(globalThis);

// RTL's auto-cleanup only self-registers under a Jest-detected global
// afterEach; under Vitest it doesn't fire on its own, so without this every
// component test after the first would render into a jsdom document that
// still has the previous test's tree in it -- confirmed directly the first
// time this was wired in (two failures: a stale "Admin panel" from a prior
// test's render still in the DOM, then a "found multiple elements" error
// once a second render piled on top of it).
afterEach(() => {
  cleanup();
  timers.cancelLeftovers();
});

afterAll(() => {
  timers.cancelLeftovers(); // anything a hook of the file's own armed after its last test
  const file = path.relative(process.cwd(), expect.getState().testPath ?? "?").replace(/\\/g, "/");
  for (const line of timers.report(file)) process.stdout.write(line + "\n");
});

// jsdom implements no ResizeObserver, and recharts' ResponsiveContainer
// constructs one on mount -- so any component test rendering a chart throws
// "ResizeObserver is not defined" before a single assertion runs. Hit first
// by JourneyScreen.test.tsx (2.4.70), whose net-worth and savings-rate arcs
// both use it. A no-op stub is sufficient: these tests assert on rendered
// text and values, never on chart geometry, and jsdom reports zero-size
// elements regardless, so a real implementation would measure nothing useful
// anyway.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (!("ResizeObserver" in globalThis)) {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
}
