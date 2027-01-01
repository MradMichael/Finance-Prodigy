/**
 * The budget period — one place that answers "which period does this date
 * belong to", "what is the current period", and "how far into it are we".
 *
 * Phase 1 shipped this module inert, with the start day fixed at 1. The
 * payday is now user-set (Setup; cycleStartDayOf), and `CYCLE_START_DAY` is
 * only the default. (CODE-04: this still said "hardcoded to 1".) What
 * Phase 1 changed is that the boundary is now expressed once instead of in 12 membership
 * filters, 28 key derivations and 3 month-walking loops — and that mixing a
 * cycle key with a calendar key stops compiling.
 *
 * ── Why the two key types are branded ────────────────────────────────────
 *
 * A cycle key and a calendar key are both `YYYY-MM` strings. They are
 * structurally identical and semantically different, which is precisely the
 * shape of 2.4.70 (a dollar figure beside the percentage that doesn't
 * produce it) and 2.4.81 (two anchoring mechanisms that agreed by
 * coincidence). Both were quiet until something moved.
 *
 * 2.4.87 recorded the requirement that came out of that: a reader mixing the
 * two must FAIL TO TYPE-CHECK. A doc comment does not satisfy it — 2.4.81
 * had one and it prevented nothing. Hence the brands. They cost nothing at
 * runtime and make the mistake unrepresentable.
 *
 * ── Why the format is still YYYY-MM ──────────────────────────────────────
 *
 * `valueForMonth` (localData.ts) is a lexical `h.ym <= ym` scan. It degrades
 * SILENTLY, not loudly, if key ordering ever stops matching chronological
 * ordering. For any start day 1..31 there is exactly one cycle starting per
 * calendar month (a 29th/30th/31st start clamps to the month's last day, as
 * nextOccurrence already does), so cycle keys stay bijective with calendar
 * months: same cardinality, same ordering, same format. The primitive is
 * safe to keep, unchanged.
 *
 * A cycle key names the calendar month the cycle STARTS in. At start day 1
 * that is the calendar month itself, which is why Phase 1 is a no-op.
 */

import { monthShort } from "./figures";

/** `YYYY-MM` of the calendar month a budget cycle STARTS in. */
export type CycleKey = string & { readonly __period: "cycle" };

/**
 * `YYYY-MM` of a literal calendar month. Distinct from CycleKey on purpose:
 * netWorthHistory stays calendar-keyed (owner's decision, 2.4.87) because it
 * holds point-in-time snapshots rather than as-of values, and relabelling a
 * snapshot into a period it was not taken in makes it a snapshot of neither.
 */
export type CalendarKey = string & { readonly __period: "calendar" };

/** A cycle-keyed history: incomeHistory, lbpRateHistory, budgetRuleHistory. */
// `at` (plan H 5b): when the snapshot effect wrote the entry -- its only
// writer -- so two devices' different entries for one key order by it.
export type CycleHistory<T = { value: number }> = ({ ym: CycleKey; at?: string } & T)[];
/** A calendar-keyed history: netWorthHistory, and nothing else. */
export type CalendarHistory<T = { value: number }> = ({ ym: CalendarKey; at?: string } & T)[];

/**
 * Boundary casts. Stored data arrives from JSON.parse as plain strings, so
 * SOMETHING has to assert the brand at the edge -- the alternative is a
 * runtime parse that would reject nothing, since both key spaces share a
 * format. Confining that assertion to two named functions makes every place
 * it happens greppable, which an inline `as CycleKey` scattered through the
 * load path would not be.
 *
 * Legitimate callers: the storage/migration boundary, and test fixtures.
 * Everywhere else should derive a key from a date (cycleKeyForDate,
 * cycleKeyForISO, currentCycleKey) so the compiler can check it.
 */
export const asCycleKey = (s: string): CycleKey => s as CycleKey;
export const asCalendarKey = (s: string): CalendarKey => s as CalendarKey;

/**
 * Phase 1: 1, i.e. calendar months. Phase 2b replaces this with a per-account
 * setting; nothing else in this module changes when it does.
 *
 * Phase 2a made `startDay` a REQUIRED parameter on every function below
 * rather than one defaulting to this constant. The default was a silent
 * fallback of exactly the kind 2.4.81 and 2.4.85 are about: a caller that
 * forgot it compiled cleanly and inherited calendar months. Required means
 * the compiler enumerates every period decision in the codebase -- which is
 * what Phase 2b needs, since it must change the ARGUMENT at each site rather
 * than this constant.
 */
export const CYCLE_START_DAY = 1;

const pad = (n: number) => String(n).padStart(2, "0");

/** The calendar month a Date falls in. */
export function calendarKeyForDate(d: Date): CalendarKey {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}` as CalendarKey;
}

/** The calendar month an ISO `YYYY-MM-DD` string falls in, without parsing. */
export function calendarKeyForISO(iso: string): CalendarKey {
  return iso.slice(0, 7) as CalendarKey;
}

/**
 * TODO 171 (A, owner, 2026-12-11): the payday as a log. Each entry is the payday in force from the period keyed
 * `fromKey` on, so a change applies from a period on and moves no period before it. Before the log, one number sliced
 * every period, past and present, and changing it re-sliced them all (2.4.102).
 */
export type PaydayEntry = {
  fromKey: CycleKey;
  day: number;
  /**
   * Owner, 2026-12-20 ("Plan storage change"; docs/plans/payday-month-before.md): the cycles this entry covers start on
   * `day` of the month before their key, so a move to a later payday needs no long cycle. Absent: their own month.
   */
  before?: true;
};
/** The payday every period function takes: one day for all periods (as before), or the log. */
export type Payday = number | readonly PaydayEntry[];

/** The day in force for a period: the log's latest entry from that period or before. Before its first entry, 1. */
export function paydayFor(payday: Payday, key: string): number {
  if (typeof payday === "number") return payday;
  return entryFor(payday, key)?.day ?? 1;
}

/** The log's entry in force for a period: its latest entry from that period or before. */
function entryFor(log: readonly PaydayEntry[], key: string): PaydayEntry | null {
  let best: PaydayEntry | null = null;
  for (const e of log) if (e.fromKey <= key && (!best || e.fromKey >= best.fromKey)) best = e;
  return best;
}

/** The period keyed `key` starts in the month before (its entry has `before`). */
export function startsBefore(payday: Payday, key: string): boolean {
  return typeof payday !== "number" && entryFor(payday, key)?.before === true;
}

/** Any entry starts its cycles in the month before: the plain paths below don't apply. */
function anyBefore(payday: Payday): boolean {
  return typeof payday !== "number" && payday.some((e) => e.before === true);
}

/** A period's first day: `day` of its own month, or of the month before when its entry has `before`. */
function keyStart(payday: Payday, key: string): Date {
  const [y, m] = key.split("-").map(Number);
  const mi = m - 1 - (startsBefore(payday, key) ? 1 : 0);
  return new Date(y, mi, effectiveStartDay(y, mi, paydayFor(payday, key)));
}

/** The payday in force now: for the word for a period ("month" or "cycle") and whether a payday is set. */
export function paydayToday(payday: Payday, now: Date = new Date()): number {
  return typeof payday === "number" ? payday : paydayFor(payday, currentCycleKey(now, payday));
}

/** One day for every period from 1970 on (a number, or a log of one entry from then): the old, fast path. */
function oneDay(payday: Payday): number | null {
  if (typeof payday === "number") return payday;
  return payday.length === 1 && payday[0].fromKey <= "1970-01" && !payday[0].before ? payday[0].day : null;
}

const nextKey = (key: string): string => {
  const [y, m] = key.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
};
const prevKey = (key: string): string => {
  const [y, m] = key.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`;
};

/**
 * TODO 171, A, PR 2 follow-up (owner, 2026-12-14): a month whose day in force is 0 starts no period. It's written when
 * a new payday has already passed this month: the current period runs on to the new payday, and its days belong to it.
 */
function skipped(payday: Payday, key: string): boolean {
  return typeof payday !== "number" && paydayFor(payday, key) === 0;
}
/** The month key of the next period that starts after `key`'s, passing over months that start none. */
function nextPeriodKey(key: string, payday: Payday): string {
  let k = nextKey(key);
  for (let i = 0; i < 1200 && skipped(payday, k); i++) k = nextKey(k);
  return k;
}
/** The month key of the last period that starts before `key`'s, passing over months that start none. */
function prevPeriodKey(key: string, payday: Payday): string {
  let k = prevKey(key);
  for (let i = 0; i < 1200 && skipped(payday, k); i++) k = prevKey(k);
  return k;
}

/** `n` periods before `key` (n = 1 is the one just before), passing over months a payday change skipped. */
export function periodBefore(key: CycleKey, payday: Payday, n = 1): CycleKey {
  let k: string = key;
  for (let i = 0; i < n; i++) k = prevPeriodKey(k, payday);
  return k as CycleKey;
}

/** The period just after `key`, passing over months a payday change skipped. */
export function periodAfter(key: CycleKey, payday: Payday): CycleKey {
  return nextPeriodKey(key, payday) as CycleKey;
}

/** This period is a plain calendar month: it starts on the 1st, and so does the next. */
function isCalendarMonth(key: string, payday: Payday): boolean {
  // PR 2 follow-up: a month that starts no period (day 0) is no calendar month, nor is the period before it.
  const next = nextKey(key);
  return !skipped(payday, key) && !skipped(payday, next) && paydayFor(payday, key) <= 1 && paydayFor(payday, next) <= 1
    && !startsBefore(payday, key) && !startsBefore(payday, next);
}

/**
 * The cycle a Date belongs to.
 *
 * At start day 1 this is the date's own calendar month. Above 1, a date
 * before the start day belongs to the cycle that began in the PREVIOUS
 * calendar month — the case that makes this a function rather than a slice.
 */
export function cycleKeyForDate(d: Date, payday: Payday): CycleKey {
  const y = d.getFullYear();
  const m = d.getMonth();
  const own = `${y}-${pad(m + 1)}`;
  // docs/plans/payday-month-before.md: with `before` the next month's period can start in this one. The latest period
  // that starts on or before the date holds it.
  if (anyBefore(payday)) {
    let k = nextKey(own);
    for (let i = 0; i < 4; i++, k = prevKey(k)) if (!skipped(payday, k) && keyStart(payday, k) <= d) return k as CycleKey;
    return prevPeriodKey(own, payday) as CycleKey;
  }
  // TODO 171: the day in force for the period keyed by the date's own month. A date before that period's start belongs
  // to the period before, which ends exactly where this one starts (cycleBounds), whatever day it began on.
  const startDay = oneDay(payday) ?? paydayFor(payday, own);
  // PR 2 follow-up: a month that starts no period (day 0) belongs wholly to the period before it.
  if (!skipped(payday, own) && (startDay <= 1 || d.getDate() >= effectiveStartDay(y, m, startDay))) {
    return own as CycleKey;
  }
  return prevPeriodKey(own, payday) as CycleKey;
}

/** The cycle an ISO `YYYY-MM-DD` string belongs to. */
export function cycleKeyForISO(iso: string, payday: Payday): CycleKey {
  if (oneDay(payday) !== null && (oneDay(payday) as number) <= 1) return iso.slice(0, 7) as CycleKey;
  return cycleKeyForDate(parseISODateLocal(iso), payday);
}

/** The cycle containing `now`. */
export function currentCycleKey(now: Date, payday: Payday): CycleKey {
  return cycleKeyForDate(now, payday);
}

/**
 * A start day past the end of a short month clamps to that month's last day,
 * matching nextOccurrence's own convention so a 31st payday behaves the same
 * way a 31st recurring charge already does.
 */
function effectiveStartDay(year: number, monthIndex: number, startDay: number): number {
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  return Math.min(startDay, daysInMonth);
}

/** Local-midnight parse, matching parseLocalDate's reasoning in localData.ts. */
function parseISODateLocal(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

/** First and last instants of a cycle, as local dates. `end` is exclusive. */
export function cycleBounds(key: CycleKey, payday: Payday): { start: Date; end: Date } {
  if (anyBefore(payday)) {
    const end = keyStart(payday, nextPeriodKey(key, payday));
    return { start: skipped(payday, key) ? end : keyStart(payday, key), end };
  }
  const [y, m] = key.split("-").map(Number);
  const mi = m - 1;
  // TODO 171: each end is the next period's start, under the day in force for it, so periods never overlap or gap.
  const single = oneDay(payday);
  // PR 2 follow-up: the end is the next period's start, passing over months that start none (day 0), so a period can
  // run past one month. A month that starts none has no days of its own: its start is that same next start.
  const [ny, nm] = (single !== null ? nextKey(key) : nextPeriodKey(key, payday)).split("-").map(Number);
  const end = new Date(ny, nm - 1, effectiveStartDay(ny, nm - 1, single ?? paydayFor(payday, `${ny}-${pad(nm)}`)));
  const start = single === null && skipped(payday, key) ? end : new Date(y, mi, effectiveStartDay(y, mi, single ?? paydayFor(payday, key)));
  return { start, end };
}

/**
 * The last instant of a cycle, as a full ISO timestamp -- what a period
 * close pins its baseline to (docs/PERIOD_CLOSE_PLAN.md Phase 2).
 *
 * cycleBounds' `end` is EXCLUSIVE (the next cycle's first local midnight),
 * so this is one millisecond before it: 26 Sep 23:59:59.999 local for the
 * cycle 27 Aug - 26 Sep. Pinning to the instant rather than the date is
 * what lets isAfterBalanceBaseline's tier 3 decide the boundary day by
 * createdAt (2.4.65) instead of excluding it wholesale.
 */
export function cycleCloseInstant(key: CycleKey, payday: Payday): string {
  return new Date(cycleBounds(key, payday).end.getTime() - 1).toISOString();
}
/** `n` cycles before `key` (n = 1 is the immediately preceding cycle). */
export function cycleKeyMinus(key: CycleKey, n: number): CycleKey {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m - 1 - n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}` as CycleKey;
}

/** Whether an ISO-dated record falls inside a cycle. */
export function isInCycle(iso: string, key: CycleKey, payday: Payday): boolean {
  const single = oneDay(payday);
  if (single !== null && single <= 1) return iso.startsWith(key);
  return cycleKeyForISO(iso, payday) === key;
}

/**
 * R4 (session 56): the records of one cycle, the same ones `list.filter((t) => isInCycle(t.date, key, startDay))`
 * gives, in the same order (so sums over them add in the same order). The dashboard asked that of the whole list
 * for every period it looks at (about 35), reading every row each time; now each (list, start day) is read once
 * into an index by cycle key and kept for as long as the list lives. Lists are never changed in place (every write
 * makes a new array), so a list's index stays right; a new list gets its own. Weakly held, like the confirmed
 * cycles index in localData.ts.
 *
 * Each row's key is `cycleKeyForISO`, which is what `isInCycle` compares: at start day 1 it is the first seven
 * characters, the same test as `startsWith` for a seven-character key. Read-only: the arrays are shared.
 */
const cycleIndex = new WeakMap<object, Map<number | string, Map<string, readonly unknown[]>>>();
const NONE: readonly never[] = Object.freeze([]);
export function transactionsInCycle<T extends { date: string }>(list: readonly T[], key: CycleKey, payday: Payday): readonly T[] {
  let byStartDay = cycleIndex.get(list);
  if (!byStartDay) cycleIndex.set(list, (byStartDay = new Map()));
  // TODO 171: one index per payday; a log of one entry from 1970 is its day, so it shares that day's index.
  const which = oneDay(payday) ?? JSON.stringify(payday);
  let index = byStartDay.get(which) as Map<string, T[]> | undefined;
  if (!index) {
    index = new Map();
    for (const t of list) {
      const k = cycleKeyForISO(t.date, payday);
      const rows = index.get(k);
      if (rows) rows.push(t); else index.set(k, [t]);
    }
    byStartDay.set(which, index);
  }
  return index.get(key) ?? NONE;
}

/**
 * How far into its cycle a date is (1-based), and how long that cycle is.
 *
 * Replaces `daysElapsed = now.getDate()` / `daysInMonth`, which drive
 * budgetPace and three user-facing strings. At start day 1 these return
 * exactly the calendar values; above 1 they are the only correct form, since
 * day-of-calendar-month says nothing about progress through a cycle that
 * began on the 27th. Phase 1 changes no output; Phase 2 relies on this.
 */
export function cycleProgress(now: Date, payday: Payday): { daysInto: number; daysInCycle: number } {
  const { start, end } = cycleBounds(cycleKeyForDate(now, payday), payday);
  const DAY = 24 * 60 * 60 * 1000;
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const daysInCycle = Math.round((midnight(end) - midnight(start)) / DAY);
  const daysInto = Math.round((midnight(now) - midnight(start)) / DAY) + 1;
  return { daysInto: Math.max(1, daysInto), daysInCycle };
}

/**
 * A local calendar day, DD/MM/YYYY (Q26, owner, session 22: one date format everywhere; it was spelled like
 * the cycle labels, "27 Sep 2026"). Cycle labels themselves are period names, the owner's form (b) below,
 * and keep their spelling.
 */
export function dayLabel(d: Date): string {
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

/**
 * How a cycle is NAMED to the user: an explicit date range, "27 Sep – 26 Oct".
 *
 * Owner's decision (form (b), 2026-09-14) over the two alternatives, both
 * rejected for stated reasons. Naming a cycle by the month it starts in --
 * "Sep 2026" for 27 Sep to 26 Oct -- is faithful to the key and reads wrong,
 * since most of that period is October. Naming it by the month that holds
 * most of its days reads naturally but breaks the key/label correspondence,
 * so a picker's value and its text would disagree: two meanings, one label,
 * which is exactly what 2.4.87 exists to prevent.
 *
 * At startDay 1 this collapses to the plain month name, so nothing changes
 * for an account that has not set a payday.
 */
export function cycleLabel(key: CycleKey, payday: Payday): string {
  const [y, m] = key.split("-").map(Number);
  if (isCalendarMonth(key, payday)) return `${monthShort(m)} ${y}`;
  const { start, end } = cycleBounds(key, payday);
  const last = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1);
  return `${start.getDate()} ${monthShort(start.getMonth() + 1)} – ${last.getDate()} ${monthShort(last.getMonth() + 1)}`;
}

/** The same range, with years -- for a report header where space allows. */
export function cycleLabelLong(key: CycleKey, payday: Payday): string {
  const [y, m] = key.split("-").map(Number);
  if (isCalendarMonth(key, payday)) return `${monthShort(m)} ${y}`;
  const { start, end } = cycleBounds(key, payday);
  const last = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1);
  const sameYear = start.getFullYear() === last.getFullYear();
  const l = `${start.getDate()} ${monthShort(start.getMonth() + 1)}${sameYear ? "" : " " + start.getFullYear()}`;
  return `${l} – ${last.getDate()} ${monthShort(last.getMonth() + 1)} ${last.getFullYear()}`;
}

/**
 * TODO 171, A, PR 2: a stored range (a close's rangeStart and rangeEnd, YYYY-MM-DD) named as cycleLabelLong names a
 * period, from its own dates: a period that ended early or late under a payday change keeps its real end.
 */
export function rangeLabelLong(startDay: string, lastDay: string): string {
  const [sy, sm, sd] = startDay.split("-").map(Number);
  const [ly, lm, ld] = lastDay.split("-").map(Number);
  if (sd === 1 && sy === ly && sm === lm && ld === new Date(ly, lm, 0).getDate()) return `${monthShort(sm)} ${sy}`;
  const l = `${sd} ${monthShort(sm)}${sy === ly ? "" : " " + sy}`;
  return `${l} – ${ld} ${monthShort(lm)} ${ly}`;
}

/** PR 2: a close named by its stored range; a record whose range isn't plain days is named from its key and day, as before. */
export function closeLabelLong(c: { cycleKey: CycleKey; rangeStart: string; rangeEnd: string; startDayAtClose: number }): string {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  return day.test(c.rangeStart ?? "") && day.test(c.rangeEnd ?? "") ? rangeLabelLong(c.rangeStart, c.rangeEnd) : cycleLabelLong(c.cycleKey, c.startDayAtClose);
}

/**
 * A numeric `YYYYMM` (e.g. 202608) back to a CycleKey.
 *
 * The numeric form exists only because recharts wants a numeric axis
 * dataKey; it is the one place a period key stops being a branded string,
 * and therefore the one place the compiler stops policing it (2.4.101).
 * Confining the conversion here keeps that boundary greppable, the same
 * reasoning as asCycleKey/asCalendarKey.
 */
export function ymKeyToCycleKey(ymKey: number): CycleKey {
  return `${Math.floor(ymKey / 100)}-${pad(ymKey % 100)}` as CycleKey;
}

/**
 * A cycle named for a CHART TICK, where the full range does not fit.
 *
 * Six ticks share the axis width, which on a phone is ~48px each; the full
 * range renders ~82px at the 11px these axes use. So the tick carries the
 * cycle's START DATE only -- "27 Aug".
 *
 * That is deliberately NOT the rejected form (a): "Aug '26" claims a month
 * for a period that is mostly September, whereas "27 Aug" names a real date
 * and claims nothing about the rest. Following 2.4.98's rule, the fallback
 * from a range is LESS information, never different information. The
 * tooltip on every one of these charts carries the full range with years,
 * so nothing is lost -- only deferred to the interaction that has room.
 *
 * At startDay 1 it collapses to the short month form these axes already
 * used, so no default account's chart changes.
 */
export function cycleTickLabel(key: CycleKey, payday: Payday): string {
  const [y, m] = key.split("-").map(Number);
  if (isCalendarMonth(key, payday)) return `${monthShort(m)} ’${String(y).slice(2)}`;
  const { start } = cycleBounds(key, payday);
  return `${start.getDate()} ${monthShort(start.getMonth() + 1)}`;
}

/**
 * The tick labels for one chart's cycles. After a payday change its cycles can be calendar months and others; then each is
 * named by its first day, so one axis never mixes "Oct ’26" with "1 Nov".
 */
export function cycleTicks(ymKeys: readonly number[], payday: Payday): (ymKey: number) => string {
  const months = ymKeys.every((k) => isCalendarMonth(ymKeyToCycleKey(k), payday));
  return (ymKey) => {
    const key = ymKeyToCycleKey(ymKey);
    if (months) return cycleTickLabel(key, payday);
    const { start } = cycleBounds(key, payday);
    return `${start.getDate()} ${monthShort(start.getMonth() + 1)}`;
  };
}

/**
 * What to call a period in user-facing copy.
 *
 * "cycle" is accurate but is jargon to someone who has never set a payday --
 * and for them the period IS the calendar month, so "month" is both natural
 * and true. Varying the noun keeps the default account's copy unchanged,
 * which is the same principle as cycleLabel collapsing to a month name.
 */
export function periodNoun(startDay: number): string {
  return startDay <= 1 ? "month" : "cycle";
}
