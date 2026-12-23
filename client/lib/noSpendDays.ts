// No-spend days (docs/plans/no-spend-days.md): from Day by day's own figures, the days with nothing spent. A day counts
// once it is over and from the account's first entry on (a day with a 7-day average); it's a no-spend day when its
// total, planned payments included, is zero or less.
import type { DayRow } from "./dailySpend";

export interface NoSpend {
  count: number;
  /** The days that count. */
  of: number;
  /** The run of no-spend days ending on the last day that counts (yesterday, this period). */
  run: number;
  /** The longest run in the period. */
  longest: number;
}

export function noSpendDays(days: readonly DayRow[], todayISO: string): NoSpend {
  let count = 0, of = 0, run = 0, longest = 0;
  for (const d of days) {
    if (d.future || d.iso >= todayISO || d.average7 === null) continue;
    of++;
    if (d.total <= 0) { count++; run++; longest = Math.max(longest, run); } else run = 0;
  }
  return { count, of, run, longest };
}

export const NO_SPEND_TEXT = {
  label: "No-spend days",
  now: (count: number, of: number) => `No-spend days: ${count} of ${of} so far.`,
  past: (count: number, of: number) => `No-spend days: ${count} of ${of}.`,
  run: (n: number) => `${n} in a row, up to yesterday.`,
  longest: (n: number) => `Longest run: ${n} days.`,
} as const;
