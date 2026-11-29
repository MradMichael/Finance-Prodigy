// TODO 136 / AUDIT 2.4.184 (owner, session 69's follow-ups): used by vitest.setup.ts only. Remembers every real timer armed
// while a test file runs, so the setup can cancel those a test leaves behind. A timer that outlives its test can fire
// in a later one, or after the test environment is gone ("window is not defined"), failing a run whose tests passed.
// Fake timers (vi.useFakeTimers) replace these functions while they're on, and aren't remembered here.
type TimerId = ReturnType<typeof setTimeout>;

/** A timer of this many ms or more can outlive its file; counted apart in the line. */
const LONG_MS = 1000;

export function trackTimers(g: { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout }) {
  const realSet = g.setTimeout, realClear = g.clearTimeout;
  const running = new Map<TimerId, number>();
  let cancelled = 0, long = 0;

  const set = (fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]): TimerId => {
    const id: TimerId = realSet(() => { running.delete(id); fn(...args); }, ms);
    running.set(id, ms ?? 0);
    return id;
  };
  // setTimeout's own extras (its promise form, for util.promisify) come along.
  for (const key of Object.getOwnPropertySymbols(realSet)) Object.defineProperty(set, key, Object.getOwnPropertyDescriptor(realSet, key)!);
  g.setTimeout = set as typeof setTimeout;
  g.clearTimeout = ((id?: TimerId) => { if (id !== undefined) running.delete(id); realClear(id); }) as typeof clearTimeout;

  return {
    /** Cancels what is still running: after each test, and once more after the last. */
    cancelLeftovers(): void {
      for (const [id, ms] of running) { realClear(id); cancelled++; if (ms >= LONG_MS) long++; }
      running.clear();
    },
    /** The file's line for the output, or null when nothing was left running. */
    report(file: string): string | null {
      return cancelled === 0 ? null : `[timers] ${file}: cancelled ${cancelled} timer${cancelled === 1 ? "" : "s"} left running (${long} of 1 s or more)`;
    },
  };
}
