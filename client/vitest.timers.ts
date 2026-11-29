// TODO 136 / AUDIT 2.4.184 (owner, session 69's follow-ups): used by vitest.setup.ts only. Remembers every real timer armed
// while a test file runs, so the setup can cancel those a test leaves behind. A timer that outlives its test can fire
// in a later one, or after the test environment is gone ("window is not defined"), failing a run whose tests passed.
// Fake timers (vi.useFakeTimers) replace these functions while they're on, and aren't remembered here.
type TimerId = ReturnType<typeof setTimeout>;

/** A timer of this many ms or more can outlive its file; counted apart in the line. */
const LONG_MS = 1000;

/**
 * The owner's rule (2026-11-29): the entry form's toast (InputPanel's showToast, 4 s) is left by every test that saves an
 * entry there. It is reported on its own line and kept out of the watched number, so only real leaks move that number.
 * Told apart by where it was armed: the function's name and file in the stack.
 */
export function isEntryFormToast(stack: string): boolean {
  return /at showToast \([^)]*[\\/]components[\\/]InputPanel\.tsx/.test(stack);
}

export function trackTimers(
  g: { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout },
  { apart = isEntryFormToast }: { apart?: (stack: string) => boolean } = {},
) {
  const realSet = g.setTimeout, realClear = g.clearTimeout;
  const running = new Map<TimerId, { ms: number; toast: boolean }>();
  let cancelled = 0, long = 0, toasts = 0;

  const set = (fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]): TimerId => {
    const id: TimerId = realSet(() => { running.delete(id); fn(...args); }, ms);
    // Only a timer of a second or more can be the toast, so only those are looked up.
    running.set(id, { ms: ms ?? 0, toast: (ms ?? 0) >= LONG_MS && apart(String(new Error().stack)) });
    return id;
  };
  // setTimeout's own extras (its promise form, for util.promisify) come along.
  for (const key of Object.getOwnPropertySymbols(realSet)) Object.defineProperty(set, key, Object.getOwnPropertyDescriptor(realSet, key)!);
  g.setTimeout = set as typeof setTimeout;
  g.clearTimeout = ((id?: TimerId) => { if (id !== undefined) running.delete(id); realClear(id); }) as typeof clearTimeout;

  return {
    /** Cancels what is still running: after each test, and once more after the last. */
    cancelLeftovers(): void {
      for (const [id, { ms, toast }] of running) {
        realClear(id);
        if (toast) { toasts++; continue; }
        cancelled++;
        if (ms >= LONG_MS) long++;
      }
      running.clear();
    },
    /** The file's lines for the output: what it left running (the watched number), and its toasts apart. None when none. */
    report(file: string): string[] {
      const lines: string[] = [];
      if (cancelled > 0) lines.push(`[timers] ${file}: cancelled ${cancelled} timer${cancelled === 1 ? "" : "s"} left running (${long} of 1 s or more)`);
      if (toasts > 0) lines.push(`[timers: toast] ${file}: the entry form's toast, ${toasts} left running (not in the watched number)`);
      return lines;
    },
  };
}
