"use client";

import { useState } from "react";
import type { LocalFinancials } from "../../lib/localData";
import { buildEfAdjustmentTx, roundMoney, cycleStartDayOf, settingsEdited, earlySalaryFor, notEarlyPatch, fmtDate, paydayOf, changePaydayPatch, pendingPayday, waitingPaydayHere, paydayThisCycle, paydayAtOnce, isoLocalDay, paidToday, paidTodayPatch, paidTodayOneOff, paidDayRange, paidDayMoves, paydayMoves, lastCycleRange, lastCycleLog, lastCyclePatch, earlySalaryRange, earlySalaryPatch, earlySalaryCycle, earlySalaryCyclePatch, longCycleDays } from "../../lib/localData";
import type { computeDashboard } from "../../lib/computeDashboard";
import { useTheme } from "../../contexts/ThemeContext";
import { SERIF } from "./shared";
import { cycleLabel, currentCycleKey, periodNoun, paydayToday, cycleBounds, periodBefore, type CycleKey, type Payday } from "../../lib/period";
import { parseAmount, cutLine } from "../../lib/amount";
import { LimitLine, NumberInput } from "../form/Primitives";
import KeptInSelect from "../form/KeptInSelect";
import { KEPT_IN } from "../../lib/keptIn";
import { fixFirstSentence } from "../../lib/missingEntries";
import { NotCountedLine } from "../MissingLines";
import { dollars } from "../../lib/figures";
import { dayOfMonth, pastPeriods, periodBefore as periodBeforeWords, thisPeriod } from "../../lib/phrases";
import { t, tn } from "../../lib/words";
import { tx } from "../words";

/**
 * Ceiling on monthly income. This field had a floor (`min="0"`, and a
 * `Math.max(0, ...)` in its own handler) but no ceiling, and it is the
 * root of a chain: ProjectionsScreen's own test-amount cap is
 * `Math.max(200, Math.round(month.income * 2))`, so an unbounded income
 * makes that cap unbounded too. Its input is correctly clamped against
 * that cap and still admitted a value rendering as
 * "$2,825,462,531,393,154,600,000,000/mo" -- the clamp was working, the
 * bound it clamped to was meaningless. Bounding income fixes it at the
 * source rather than adding a second guard downstream.
 *
 * Same figure Projections already falls back to when no income is set
 * yet (`MAX_TEST_AMOUNT`'s `1_000_000` branch); deliberately not
 * refactored into one shared constant here, which would be a wider
 * change than this fix was scoped to.
 */
const MAX_INCOME = 1_000_000;

/**
 * Payday, 1..28. Capped at 28 rather than 31 deliberately: a 29th/30th/31st
 * payday would clamp to the month's last day (period.ts does this, matching
 * nextOccurrence), which means a 31st payday silently becomes the 28th every
 * February. That is defensible arithmetic and a confusing setting, so the
 * field does not offer it. 1 means calendar months -- the default, and what
 * every account has until this is changed.
 */
const MAX_CYCLE_START_DAY = 28;

export default function SetupScreen({
  financials,
  dashData,
  onChange,
}: {
  financials: LocalFinancials;
  dashData: ReturnType<typeof computeDashboard>;
  onChange: (f: LocalFinancials) => void;
}) {
  const T = useTheme();
  // TODO 152, PR C (M8): the income is cut as it's typed, so its line says so until the box changes.
  const [incomeCut, setIncomeCut] = useState(false);
  const update = (patch: Partial<LocalFinancials>) => onChange({ ...financials, ...patch });

  // Reads computeDashboard.ts's own emergencyFund.targetAmount instead of
  // recomputing locally -- this used to multiply financials.income (the
  // raw stored salary) by target-months directly, disagreeing with
  // Overview/Projections in two ways: it ignored the needs% factor (~2x
  // too high), and it ignored any one-off INCOME transaction logged this
  // month, which computeDashboard.ts folds into effective income.
  const efTarget = dashData.emergencyFund.targetAmount;
  const efBalance = dashData.emergencyFund.balance;

  // Phase 2.6.3c: this field no longer edits emergencyFundOpeningBalance
  // directly -- it reads as "your real current balance." Local state only
  // while actively editing (null = show the live derived value); committing
  // on blur, not per keystroke, so typing "1200" doesn't create three
  // separate correction transactions along the way. A delta of 0 (clicked
  // in, clicked out, nothing changed) creates nothing.
  const [efBalanceInput, setEfBalanceInput] = useState<string | null>(null);

  // ── Payday ────────────────────────────────────────────────────────────
  // Changing this re-slices every period boundary in the app, including
  // past ones, so it confirms at the point of change rather than saving on
  // a keystroke. `cycleStartDayChangedAt` is a STAMP, not a seen-flag: the
  // Overview banner it drives expires when the cycle key advances, so it
  // explains the first cycle under the new boundary and then stops on its
  // own without anything needing to be dismissed or cleaned up.
  // Draft state is a STRING, not a number, for the same reason the LBP rate
  // field's is: a number cannot represent "the field is empty" or "half a
  // number has been typed". Holding it as a number meant clearing the field
  // snapped it to 1 and the next keystroke appended to that, so typing "27"
  // into a cleared field produced 127. Caught by this field's own tests.
  // TODO 171, PR 2: the field holds the day chosen; a change applies from the next period (changePaydayPatch), so the
  // day in force now, and the range named for now, come from the log.
  const startDay = cycleStartDayOf(financials);
  const payday = paydayOf(financials);
  const dayNow = paydayToday(payday);
  const nounNow = periodNoun(dayNow);
  const waiting = pendingPayday(financials);
  const [startDayDraft, setStartDayDraft] = useState<string | null>(null);
  const parsedDraft = startDayDraft == null || startDayDraft.trim() === ""
    ? null
    : Math.min(MAX_CYCLE_START_DAY, Math.max(1, parseInt(startDayDraft, 10) || 1));
  const pendingStartDay = parsedDraft != null && parsedDraft !== startDay ? parsedDraft : null;

  function commitStartDay(next: number, thisCycle = false) {
    update(changePaydayPatch(financials, next, new Date(), { thisCycle }));
    setStartDayDraft(null);
  }
  // What the confirm says: when the new day applies, and what the period before it runs (it alone gets shorter or
  // longer). No new entry means changing back to the day in force, which drops the change still waiting.
  const preview = pendingStartDay != null ? changePaydayPatch(financials, pendingStartDay).paydayLog ?? [] : [];
  const previewFrom = preview.find((e) => e.fromKey > currentCycleKey(new Date(), payday) && e.day > 0); // not a skipped month (day 0)
  // Owner, 2026-12-19: with nothing logged before this period, a payday still ahead this month applies at once.
  const atOnce = pendingStartDay != null ? paydayAtOnce(financials, pendingStartDay) : null;
  // Owner, 2026-12-14: the new day can also start the cycle you're in (paydayThisCycle), unless the cycle before is closed.
  // A payday applied at once has no "From this cycle" (PR B: the month-before entry could otherwise offer one).
  // A change still waiting offers it too: its day is already in the field, so typing it opens no confirm.
  const [waitingOpen, setWaitingOpen] = useState(false);
  const waitingDay = pendingStartDay == null ? waitingPaydayHere(financials) : null;
  const hereDay = pendingStartDay != null ? (atOnce ? null : pendingStartDay) : waitingOpen ? waitingDay : null;
  const here = hereDay != null ? paydayThisCycle(financials, hereDay) : null;
  const hereLog = here && !here.prevClosed ? changePaydayPatch(financials, hereDay!, new Date(), { thisCycle: true }).paydayLog ?? [] : [];
  const hereMoves = here && !here.prevClosed ? paydayMoves(financials, hereLog, currentCycleKey(new Date(), payday), here.prevKey) : null;
  // Owner, 2026-12-17: "I got paid today" makes today this month's payday; the confirm shows the dates first.
  const [paidOpen, setPaidOpen] = useState(false);
  const paid = dayNow > 1 ? paidToday(financials) : null; // calendar months (payday 1) have no payday to move
  // Owner, 2026-12-20 (docs/plans/payday-gaps.md, fix 2): the day the salary came, up to 14 days back; today by default.
  const [paidDay, setPaidDay] = useState<string | null>(null);
  const paidRange = paidDayRange(financials);
  const paidOn = paid ? (paidToday(financials, new Date(), paidDay ?? paidRange.max) ?? paid) : null;
  const paidPatch = paidOn && !paidOn.prevClosed ? paidTodayPatch(financials, new Date(), { day: paidOn.start }) : null;
  const paidLog = paidPatch?.paydayLog ?? [];
  // Owner, 2026-12-20 ("Build, one-off first"): next month back to the usual payday comes first.
  const oneOff = paidOn && !paidOn.prevClosed ? paidTodayOneOff(financials, new Date(), paidOn.start) : null;
  const oneOffPatch = oneOff && paidOn ? paidTodayPatch(financials, new Date(), { oneOff: true, day: paidOn.start }) : null;
  const pickedDay = paidOn ? Number(paidOn.start.slice(8, 10)) : 0;
  const moves = paidOn && !paidOn.prevClosed ? paidDayMoves(financials, new Date(), paidOn.start) : { intoThis: 0, intoBefore: 0 };
  const closePaid = () => { setPaidOpen(false); setPaidDay(null); setStartDayDraft(null); };
  // Owner, 2026-12-20 ("Fix 4, then storage"): "My salary came early" here too, while the next payday is 1 to 14 days away.
  const earlyRange = dayNow > 1 ? earlySalaryRange(financials) : null;
  const earlySaved = earlyRange != null && (financials.salaryArrivals ?? []).some((a) => a.key === earlyRange.key);
  const [earlyOpen, setEarlyOpen] = useState(false);
  // Owner, 2026-12-21 (docs/plans/payday-last-cycle.md): the day the last cycle started, up to 14 days either way.
  const lastRange = dayNow > 1 ? lastCycleRange(financials) : null; // calendar months (payday 1) have no payday to move
  const [lastOpen, setLastOpen] = useState(false);
  const [lastDay, setLastDay] = useState<string | null>(null);
  const lastLog = lastRange && lastDay ? lastCycleLog(financials, lastDay) : null;
  const lastMoves = lastRange && lastLog ? paydayMoves(financials, lastLog, lastRange.key, lastRange.prevKey) : null;
  const [earlyDay, setEarlyDay] = useState<string | null>(null);
  // An early salary can start its cycle on the day it came, from the line that says it's counted.
  const earlyCycle = financials.salaryIntoBalanceId ? earlySalaryCycle(financials) : null;
  const earlyMoves = earlyCycle && !earlyCycle.prevClosed ? paydayMoves(financials, earlyCycle.log, earlyCycle.key, earlyCycle.prevKey).intoThis : 0;
  const [earlyCycleOpen, setEarlyCycleOpen] = useState(false);

  /** The dates a cycle would run under a change not saved yet and, when that's very long, its days: it's judged on one income. */
  const runs = (key: CycleKey, log: Payday) => {
    const days = longCycleDays(key, log);
    return <>{cycleLabel(key, log)}{days !== null && <span style={{ color: T.brass }}> ({tn(days, "{n} day, judged on one month's income", "{n} days, judged on one month's income")})</span>}</>;
  };

  const previewDates = (from: CycleKey) => ({ date: fmtDate(isoLocalDay(cycleBounds(from, preview).start)), range: runs(periodBefore(from, preview), preview) });
  const hereDates = (on: { start: string; prevKey: CycleKey }) => ({
    period: thisPeriod(nounNow), date: fmtDate(on.start), range: runs(currentCycleKey(new Date(), payday), hereLog),
    before: periodBeforeWords(nounNow), beforeRange: runs(on.prevKey, hereLog),
  });

  /** What starting the cycle you're in on the new day would do, for both places that offer it. Wording drafted for the owner's word. */
  const hereLines = (alsoOffered: boolean) => here && (
    <>
      {here.prevClosed
        ? <p className="text-[11px]" style={{ color: T.mute }}>
            {t("{cycle} is closed. Reopen it first to start {period} on {date}.", { cycle: cycleLabel(here.prevKey, payday), period: thisPeriod(nounNow), date: fmtDate(here.start) })}
          </p>
        : <p className="text-[11px]" style={{ color: T.mute }}>
            {alsoOffered
              ? tx("Or start {period} on {date}: it then runs {range}, and {before} runs {beforeRange}.", hereDates(here))
              : tx("Start {period} on {date}: it then runs {range}, and {before} runs {beforeRange}.", hereDates(here))}
          </p>}
      {hereMoves && hereMoves.intoThis > 0 && (
        <p className="text-[11px]" style={{ color: T.mute }}>{tn(hereMoves.intoThis, "{n} entry already logged moves into {period}.", "{n} entries already logged move into {period}.", { period: thisPeriod(nounNow) })}</p>
      )}
      {hereMoves && hereMoves.intoBefore > 0 && (
        <p className="text-[11px]" style={{ color: T.mute }}>{tn(hereMoves.intoBefore, "{n} entry already logged moves into {period}.", "{n} entries already logged move into {period}.", { period: periodBeforeWords(nounNow) })}</p>
      )}
    </>
  );

  function commitEfBalance(raw: string) {
    const parsed = parseAmount(raw);
    // An empty or unparseable field is DISCARDED, never committed -- the same
    // shape as commitLbpRate on the Currency screen, which this field used to
    // contradict on the same screen (2.4.104).
    //
    // It was `parseFloat(raw) || 0`, so an emptied field read as "my balance
    // is now zero" and committed a correction of -balance, silently wiping
    // the fund. Discarding, not clamping to 0: clamping would still wipe it,
    // just deliberately. Typing 0 is an instruction; clearing the field is
    // not, and a paste of unparseable text is not either.
    if (parsed !== null) {
      const entered = Math.max(0, parsed);
      const delta = roundMoney(entered - efBalance);
      if (delta !== 0) {
        update({ transactions: [buildEfAdjustmentTx(delta, { stated: entered, base: efBalance }), ...financials.transactions] });
      }
    }
    setEfBalanceInput(null);
  }

  // Proof, not just a promise, that a raise/job change doesn't rewrite past
  // months -- incomeHistory (snapshotted per calendar month by app/page.tsx
  // whenever income actually changes) already drives every past-month
  // calculation (sixMonthTrend, budgetRollover, savingsStreak all read it
  // via computeDashboard.ts's incomeForMonth), this just makes that visible.
  // incomeHistory is CYCLE-keyed (period.ts:50), so its keys are named by
  // cycleLabel, not by the month the key happens to carry -- "Aug 2026" for
  // 27 Aug - 26 Sep is label form (a), rejected in 2.4.98. Collapses to the
  // plain month name at payday 1. Each cycle is named by its own payday (the log), so a change of payday leaves the
  // past cycles' dates as they were, as on every other screen.
  const monthLabel = (ym: CycleKey) => cycleLabel(ym, payday);
  const incomeHistoryDisplay = [...(financials.incomeHistory ?? [])]
    .sort((a, b) => b.ym.localeCompare(a.ym))
    .slice(0, 6)
    .map((h) => ({ ym: h.ym, value: h.value, label: monthLabel(h.ym) }));

  return (
    <main className="min-h-screen px-4 py-8 md:px-10" style={{ background: T.ink }}>
      <div className="max-w-xl mx-auto space-y-6">

        <div>
          <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>ESSA</p>
          <h1 className="text-3xl mt-1" style={SERIF}>{t("Setup")}</h1>
          <p className="text-sm mt-2" style={{ color: T.mute }}>{t("Configure your profile and financial preferences.")}</p>
        </div>

        {financials.income === 0 && (
          <div className="rounded-2xl px-5 py-4" style={{ background: T.brass + "18", border: `1px solid ${T.brass}35`, color: T.brass }}>
            <p className="text-sm font-medium">{t("Set your monthly income to unlock the dashboard")}</p>
            <p className="text-xs mt-1" style={{ color: T.mute }}>{t("All insights, budgets, and projections are calculated from your income.")}</p>
          </div>
        )}

        {/* Profile */}
        <div className="rounded-2xl p-6 space-y-4" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <p className="text-xs uppercase tracking-widest font-semibold" style={{ color: T.mute }}>{t("Profile")}</p>

          <div>
            <label htmlFor="setup-name" className="block text-xs mb-1.5" style={{ color: T.mute }}>{t("Your name")}</label>
            <input
              id="setup-name"
              className="w-full rounded-xl px-4 py-2.5 text-sm"
              style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none" }}
              value={financials.userName}
              onChange={(e) => update({ userName: e.target.value })}
              placeholder={t("Your name")}
            />
          </div>

          <div>
            <label htmlFor="setup-income" className="block text-xs mb-1.5" style={{ color: T.mute }}>{t("Monthly income (USD)")}</label>
            <NumberInput
              id="setup-income"
              className="w-full rounded-xl px-4 py-2.5 text-sm tabular-nums"
              style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none" }}
              inputMode="decimal" min={0} max={MAX_INCOME} step={100}
              value={financials.income || ""}
              // `max` bounds the up and down keys; the handler clamps anything
              // typed, pasted or autofilled past it.
              onChange={(raw) => { setIncomeCut((parseAmount(raw) ?? 0) > MAX_INCOME); update({ income: Math.min(MAX_INCOME, Math.max(0, parseAmount(raw) ?? 0)), ...settingsEdited(financials, ["income"]) }); }}
              aria-describedby={incomeCut ? "setup-income-limit" : undefined}
              placeholder="e.g. 3500"
            />
            <LimitLine id="setup-income-limit" text={incomeCut ? cutLine(MAX_INCOME) : ""} />
            <p className="text-[11px] mt-1.5 px-1" style={{ color: T.mute }}>
              {t("Changing this only affects {period} onward — a raise or a new job never rewrites how {past} were judged. A one-off bonus or gift doesn't belong here; log it as an Income entry in My Finances instead.", { period: thisPeriod(periodNoun(startDay)), past: pastPeriods(periodNoun(startDay)) })}
            </p>
            {/* CUR-03 (owner, session 30, entry 4 (a)): wording approved as drafted, merged in session 31; CUR-03 closes as by design. */}
            <p className="text-[11px] mt-1.5 px-1" style={{ color: T.mute }}>
              {t("Income and your safety net are kept in dollars. If you're paid or save in lira, enter the dollar value at today's rate, and update it when the rate moves.")}
            </p>
            {/* T2 (owner, session 33, DECISIONS_PENDING 13 (b); wording approved): the balance the salary is
                paid into. Synced and stamped with income (SETTING_FIELDS); "—" is none. */}
            <label htmlFor="setup-salary-into" className="block text-xs mt-4 mb-1.5" style={{ color: T.mute }}>{t("Salary paid into")}</label>
            <select
              id="setup-salary-into"
              className="w-full rounded-xl px-4 py-2.5 text-sm"
              style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none" }}
              value={financials.salaryIntoBalanceId ?? ""}
              onChange={(e) => update({ salaryIntoBalanceId: e.target.value || undefined, ...settingsEdited(financials, ["income"]) })}
            >
              <option value="">—</option>
              {(financials.trackedBalances ?? []).map((tb) => <option key={tb.id} value={tb.id}>{tb.name}</option>)}
            </select>
            <p className="text-[11px] mt-1.5 px-1" style={{ color: T.mute }}>
              {t("On payday, ESSA adds your salary to this balance. It isn't counted as extra income.")}
            </p>
            {/* TODO 171, A, PR 3 (A2; wording drafted for the owner's word): the early salary that's counted, and its undo. */}
            {(() => {
              const early = financials.salaryIntoBalanceId ? earlySalaryFor(financials) : null;
              if (!early) return null;
              return (
                <div className="mt-1.5 px-1 flex items-start justify-between gap-2">
                  <p className="text-[11px]" style={{ color: T.mute }}>
                    {t("Your salary came early, on {date}. ESSA added it to this balance that day. It counts as income from payday.", { date: fmtDate(early.day) })}
                  </p>
                  <button
                    type="button"
                    className="shrink-0 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg transition-all"
                    style={{ border: `1px solid ${T.line}`, color: T.mute }}
                    onClick={() => update(notEarlyPatch(financials, early.key))}
                  >
                    {t("Not early")}
                  </button>
                </div>
              );
            })()}
            {/* Wording drafted for the owner's word. */}
            {earlyCycle && !earlyCycleOpen && (
              <button
                type="button"
                className="mt-1 text-[11px] underline px-1"
                style={{ color: T.mute }}
                onClick={() => setEarlyCycleOpen(true)}
              >
                {t("Start the new cycle that day")}
              </button>
            )}
            {earlyCycle && earlyCycleOpen && (
              <div className="mt-2 rounded-xl px-3 py-3 space-y-2" style={{ background: T.ink, border: `1px solid ${T.brass}` }}>
                {earlyCycle.prevClosed
                  ? <p className="text-[11px]" style={{ color: T.mute }}>{t("{cycle} is closed. Reopen it first to start the new cycle on {date}.", { cycle: cycleLabel(earlyCycle.prevKey, payday), date: fmtDate(earlyCycle.day) })}</p>
                  : <>
                      <p className="text-xs" style={{ color: T.text }}>{t("Start the new cycle on {date}?", { date: fmtDate(earlyCycle.day) })}</p>
                      <p className="text-[11px]" style={{ color: T.mute }}>{tx("It then runs {range}, and the cycle before runs {beforeRange}. Later paydays stay as they are.", { range: runs(earlyCycle.key, earlyCycle.log), beforeRange: runs(earlyCycle.prevKey, earlyCycle.log) })}</p>
                      {earlyMoves > 0 && (
                        <p className="text-[11px]" style={{ color: T.mute }}>{tn(earlyMoves, "{n} entry already logged moves into it.", "{n} entries already logged move into it.")}</p>
                      )}
                    </>}
                <div className="flex gap-2">
                  {!earlyCycle.prevClosed && (
                    <button
                      type="button"
                      className="rounded-lg px-3 py-1.5 text-xs font-medium"
                      style={{ background: T.brass, color: T.ink }}
                      onClick={() => {
                        const patch = earlySalaryCyclePatch(financials);
                        if (patch) update(patch);
                        setEarlyCycleOpen(false);
                      }}
                    >
                      {t("Start it")}
                    </button>
                  )}
                  <button
                    type="button"
                    className="rounded-lg px-3 py-1.5 text-xs"
                    style={{ background: "transparent", border: `1px solid ${T.line}`, color: T.mute }}
                    onClick={() => setEarlyCycleOpen(false)}
                  >
                    {t("Cancel")}
                  </button>
                </div>
              </div>
            )}
            {incomeHistoryDisplay.length > 1 && (
              <div className="mt-3 rounded-xl px-3 py-2.5 space-y-1.5" style={{ background: T.ink, border: `1px solid ${T.line}` }}>
                <p className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.mute }}>{t("Income history")}</p>
                {incomeHistoryDisplay.map((h) => (
                  <div key={h.ym} className="flex justify-between text-xs">
                    <span style={{ color: T.mute }}>{h.label}</span>
                    <span className="tabular-nums" style={{ color: T.text }}>{dollars(h.value)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <label htmlFor="setup-payday" className="block text-xs mb-1.5" style={{ color: T.mute }}>{t("Payday (day of month)")}</label>
            <NumberInput
              id="setup-payday"
              className="w-full rounded-xl px-4 py-2.5 text-sm tabular-nums"
              style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none" }}
              inputMode="numeric" min={1} max={MAX_CYCLE_START_DAY} step={1}
              value={startDayDraft ?? String(startDay)}
              onChange={setStartDayDraft}
            />
            <p className="text-[11px] mt-1.5 px-1" style={{ color: T.mute }}>
              {nounNow === "month"
                ? t("Your budget month runs from this day to the day before it next comes round. Leave it at 1 for calendar months.")
                : t("Your budget cycle runs from this day to the day before it next comes round. Leave it at 1 for calendar months.")}
              {dayNow > 1 && " " + t("Right now that's {cycle}.", { cycle: cycleLabel(currentCycleKey(new Date(), payday), payday) })}
            </p>
            {waiting && pendingStartDay == null && (
              <p className="text-[11px] mt-1 px-1" style={{ color: T.text }}>
                {t("Your payday moves to the {day} on {date}. Until then it's the {was}.", { day: dayOfMonth(waiting.day), date: fmtDate(waiting.from), was: dayOfMonth(waiting.was) })}
              </p>
            )}
            {waitingDay != null && !waitingOpen && (
              <button
                type="button"
                className="mt-1 text-[11px] underline px-1"
                style={{ color: T.mute }}
                onClick={() => setWaitingOpen(true)}
              >
                {t("Start it from {period} instead", { period: thisPeriod(nounNow) })}
              </button>
            )}
            {waitingDay != null && waitingOpen && here && (
              <div className="mt-3 rounded-xl px-3 py-3 space-y-2" style={{ background: T.ink, border: `1px solid ${T.brass}` }}>
                {hereLines(false)}
                <div className="flex gap-2">
                  {!here.prevClosed && (
                    <button
                      type="button"
                      className="rounded-lg px-3 py-1.5 text-xs font-medium"
                      style={{ background: T.brass, color: T.ink }}
                      onClick={() => { commitStartDay(waitingDay, true); setWaitingOpen(false); }}
                    >
                      {t("From {period}", { period: thisPeriod(nounNow) })}
                    </button>
                  )}
                  <button
                    type="button"
                    className="rounded-lg px-3 py-1.5 text-xs"
                    style={{ background: "transparent", border: `1px solid ${T.line}`, color: T.mute }}
                    onClick={() => setWaitingOpen(false)}
                  >
                    {t("Cancel")}
                  </button>
                </div>
              </div>
            )}
            {/* Wording drafted for the owner's word. */}
            {paid == null && dayNow > 1 && (
              <p className="text-[11px] mt-1 px-1" style={{ color: T.mute }}>{t("Your cycle already starts today.")}</p>
            )}
            {paid != null && !paidOpen && (
              <div className="mt-2">
                <button
                  type="button"
                  className="rounded-lg px-3 py-1.5 text-xs font-medium"
                  style={{ background: "transparent", border: `1px solid ${T.brass}`, color: T.brass }}
                  onClick={() => setPaidOpen(true)}
                >
                  {t("I got paid today")}
                </button>
                <p className="text-[11px] mt-1 px-1" style={{ color: T.mute }}>{t("Your new cycle starts that day.")}</p>
              </div>
            )}
            {earlyRange != null && !earlySaved && !earlyOpen && (financials.salaryIntoBalanceId
              ? (
                <div className="mt-2">
                  <button
                    type="button"
                    className="rounded-lg px-3 py-1.5 text-xs font-medium"
                    style={{ background: "transparent", border: `1px solid ${T.brass}`, color: T.brass }}
                    onClick={() => setEarlyOpen(true)}
                  >
                    {t("My salary came early")}
                  </button>
                  <p className="text-[11px] mt-1 px-1" style={{ color: T.mute }}>{t("Your cycle stays as it is; the money shows from that day.")}</p>
                </div>
              )
              : <p className="text-[11px] mt-2 px-1" style={{ color: T.mute }}>{t("Set \"Salary paid into\" above to log a salary that came early.")}</p>
            )}
            {earlyRange != null && !earlySaved && earlyOpen && financials.salaryIntoBalanceId && (
              <div className="mt-3 rounded-xl px-3 py-3 space-y-2" style={{ background: T.ink, border: `1px solid ${T.brass}` }}>
                <label className="flex items-center gap-2 text-[11px]" style={{ color: T.mute }}>
                  {t("Came on")}
                  <input
                    type="date"
                    className="rounded-lg px-2 py-1 text-xs tabular-nums"
                    style={{ background: T.panel, border: `1px solid ${T.line}`, color: T.text, outline: "none" }}
                    min={earlyRange.min} max={earlyRange.max} value={earlyDay ?? earlyRange.max}
                    onChange={(e) => setEarlyDay(e.target.value || null)}
                  />
                </label>
                <p className="text-[11px]" style={{ color: T.mute }}>{t("It counts as income from payday, {date}.", { date: fmtDate(earlyRange.payday) })}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="rounded-lg px-3 py-1.5 text-xs font-medium"
                    style={{ background: T.brass, color: T.ink }}
                    onClick={() => {
                      const patch = earlySalaryPatch(financials, earlyDay ?? earlyRange.max);
                      if (patch) update(patch);
                      setEarlyOpen(false); setEarlyDay(null);
                    }}
                  >
                    {t("Save")}
                  </button>
                  <button
                    type="button"
                    className="rounded-lg px-3 py-1.5 text-xs"
                    style={{ background: "transparent", border: `1px solid ${T.line}`, color: T.mute }}
                    onClick={() => { setEarlyOpen(false); setEarlyDay(null); }}
                  >
                    {t("Cancel")}
                  </button>
                </div>
              </div>
            )}
            {paidOn != null && paidOpen && (
              <div className="mt-3 rounded-xl px-3 py-3 space-y-2" style={{ background: T.ink, border: `1px solid ${T.brass}` }}>
                <label className="flex items-center gap-2 text-[11px]" style={{ color: T.mute }}>
                  {t("Paid on")}
                  <input
                    type="date"
                    className="rounded-lg px-2 py-1 text-xs tabular-nums"
                    style={{ background: T.panel, border: `1px solid ${T.line}`, color: T.text, outline: "none" }}
                    min={paidRange.min} max={paidRange.max} value={paidOn.start}
                    onChange={(e) => setPaidDay(e.target.value || null)}
                  />
                </label>
                {paidOn.prevClosed
                  ? <p className="text-xs" style={{ color: T.text }}>{paidOn.start === paidRange.max
                      ? t("{cycle} is closed. Reopen it first to start a cycle today.", { cycle: cycleLabel(paidOn.prevKey, payday) })
                      : t("{cycle} is closed. Reopen it first to start a cycle on that day.", { cycle: cycleLabel(paidOn.prevKey, payday) })}</p>
                  : <>
                      <p className="text-xs" style={{ color: T.text }}>{paidOn.start === paidRange.max
                        ? tx("Start a new cycle today, {date}? The cycle before then runs {range}.", { date: fmtDate(paidOn.start), range: runs(paidOn.prevKey, paidLog) })
                        : tx("Start a new cycle on {date}? The cycle before then runs {range}.", { date: fmtDate(paidOn.start), range: runs(paidOn.prevKey, paidLog) })}</p>
                      {oneOff && oneOffPatch && (
                        <p className="text-[11px]" style={{ color: T.mute }}>{tx("Back to the {day} next month: this cycle runs {range}.", { day: dayOfMonth(oneOff.usual), range: runs(paidOn.key, oneOffPatch.paydayLog ?? []) })}</p>
                      )}
                      <p className="text-[11px]" style={{ color: T.mute }}>{tx("Keep the {day}: this cycle runs {range}, and later paydays are the {day}.", { day: dayOfMonth(pickedDay), range: runs(paidOn.key, paidLog) })}</p>
                      {moves.intoThis > 0 && (
                        <p className="text-[11px]" style={{ color: T.mute }}>{tn(moves.intoThis, "{n} entry already logged moves into {period}.", "{n} entries already logged move into {period}.", { period: t("this cycle") })}</p>
                      )}
                      {moves.intoBefore > 0 && (
                        <p className="text-[11px]" style={{ color: T.mute }}>{tn(moves.intoBefore, "{n} entry already logged moves into {period}.", "{n} entries already logged move into {period}.", { period: t("the cycle before") })}</p>
                      )}
                    </>}
                <div className="flex flex-wrap gap-2">
                  {oneOff && oneOffPatch && (
                    <button
                      type="button"
                      className="rounded-lg px-3 py-1.5 text-xs font-medium"
                      style={{ background: T.brass, color: T.ink }}
                      onClick={() => { update(oneOffPatch); closePaid(); }}
                    >
                      {t("Start it, back to the {day}", { day: dayOfMonth(oneOff.usual) })}
                    </button>
                  )}
                  {paidPatch && (
                    <button
                      type="button"
                      className="rounded-lg px-3 py-1.5 text-xs font-medium"
                      style={oneOffPatch ? { background: "transparent", border: `1px solid ${T.brass}`, color: T.brass } : { background: T.brass, color: T.ink }}
                      onClick={() => { update(paidPatch); closePaid(); }}
                    >
                      {t("Start it, keep the {day}", { day: dayOfMonth(pickedDay) })}
                    </button>
                  )}
                  <button
                    type="button"
                    className="rounded-lg px-3 py-1.5 text-xs"
                    style={{ background: "transparent", border: `1px solid ${T.line}`, color: T.mute }}
                    onClick={() => { setPaidOpen(false); setPaidDay(null); }}
                  >
                    {t("Cancel")}
                  </button>
                </div>
              </div>
            )}
            {/* Wording drafted for the owner's word. */}
            {lastRange != null && pendingStartDay == null && !lastOpen && (
              <div className="mt-2">
                <button
                  type="button"
                  className="text-[11px] underline px-1"
                  style={{ color: T.mute }}
                  onClick={() => setLastOpen(true)}
                >
                  {t("Change when your last cycle started")}
                </button>
              </div>
            )}
            {lastRange != null && pendingStartDay == null && lastOpen && (
              <div className="mt-3 rounded-xl px-3 py-3 space-y-2" style={{ background: T.ink, border: `1px solid ${T.brass}` }}>
                {lastRange.closedKey
                  ? <p className="text-[11px]" style={{ color: T.mute }}>{t("{cycle} is closed. Reopen it first to change when your last cycle started.", { cycle: cycleLabel(lastRange.closedKey, payday) })}</p>
                  : <>
                      <label className="flex items-center gap-2 text-[11px]" style={{ color: T.mute }}>
                        {t("Your last cycle started on")}
                        <input
                          type="date"
                          className="rounded-lg px-2 py-1 text-xs tabular-nums"
                          style={{ background: T.panel, border: `1px solid ${T.line}`, color: T.text, outline: "none" }}
                          min={lastRange.min} max={lastRange.max} value={lastDay ?? lastRange.start}
                          onChange={(e) => setLastDay(e.target.value || null)}
                        />
                      </label>
                      {lastLog && (
                        <p className="text-[11px]" style={{ color: T.mute }}>{tx("It then runs {range}, and the cycle before runs {beforeRange}.", { range: runs(lastRange.key, lastLog), beforeRange: runs(lastRange.prevKey, lastLog) })}</p>
                      )}
                      {lastMoves && lastMoves.intoThis > 0 && (
                        <p className="text-[11px]" style={{ color: T.mute }}>{tn(lastMoves.intoThis, "{n} entry already logged moves into it.", "{n} entries already logged move into it.")}</p>
                      )}
                      {lastMoves && lastMoves.intoBefore > 0 && (
                        <p className="text-[11px]" style={{ color: T.mute }}>{tn(lastMoves.intoBefore, "{n} entry already logged moves into {period}.", "{n} entries already logged move into {period}.", { period: t("the cycle before") })}</p>
                      )}
                    </>}
                <div className="flex gap-2">
                  {lastLog && (
                    <button
                      type="button"
                      className="rounded-lg px-3 py-1.5 text-xs font-medium"
                      style={{ background: T.brass, color: T.ink }}
                      onClick={() => {
                        const patch = lastDay ? lastCyclePatch(financials, lastDay) : null;
                        if (patch) update(patch);
                        setLastOpen(false); setLastDay(null);
                      }}
                    >
                      {t("Save")}
                    </button>
                  )}
                  <button
                    type="button"
                    className="rounded-lg px-3 py-1.5 text-xs"
                    style={{ background: "transparent", border: `1px solid ${T.line}`, color: T.mute }}
                    onClick={() => { setLastOpen(false); setLastDay(null); }}
                  >
                    {t("Cancel")}
                  </button>
                </div>
              </div>
            )}
            {pendingStartDay != null && (
              <div className="mt-3 rounded-xl px-3 py-3 space-y-2" style={{ background: T.ink, border: `1px solid ${T.brass}` }}>
                <p className="text-xs" style={{ color: T.text }}>
                  {t("Move payday to the {day}?", { day: dayOfMonth(pendingStartDay) })}
                </p>
                <p className="text-[11px]" style={{ color: T.mute }}>
                  {atOnce
                    ? tx("It applies at once: {period} runs {range}. Nothing is logged before it, so no entry moves.", { period: thisPeriod(periodNoun(pendingStartDay)), range: runs(currentCycleKey(new Date(), preview), preview) })
                    : previewFrom
                    ? (nounNow === "month"
                      ? tx("It applies from {date}. The month before that runs {range}. Past months keep their dates. Nothing is deleted, and you can change it back before then.", previewDates(previewFrom.fromKey))
                      : tx("It applies from {date}. The cycle before that runs {range}. Past cycles keep their dates. Nothing is deleted, and you can change it back before then.", previewDates(previewFrom.fromKey)))
                    : t("The change still waiting is dropped, and nothing else moves.")}
                </p>
                {hereLines(true)}
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="rounded-lg px-3 py-1.5 text-xs font-medium"
                    style={{ background: T.brass, color: T.ink }}
                    onClick={() => commitStartDay(pendingStartDay)}
                  >
                    {t("Move payday")}
                  </button>
                  {here && !here.prevClosed && (
                    <button
                      type="button"
                      className="rounded-lg px-3 py-1.5 text-xs font-medium"
                      style={{ background: "transparent", border: `1px solid ${T.brass}`, color: T.brass }}
                      onClick={() => commitStartDay(pendingStartDay, true)}
                    >
                      {t("From {period}", { period: thisPeriod(nounNow) })}
                    </button>
                  )}
                  <button
                    type="button"
                    className="rounded-lg px-3 py-1.5 text-xs"
                    style={{ background: "transparent", border: `1px solid ${T.line}`, color: T.mute }}
                    onClick={() => setStartDayDraft(null)}
                  >
                    {t("Keep the {day}", { day: dayOfMonth(startDay) })}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* The LBP rate field and its staleness indicator moved to
            CurrencyScreen on 2026-09-13. Deliberately no copy and no link
            left here: the field WRITES (rate + lbpRateUpdatedAt), so a
            second editable copy would mean two surfaces stamping "just
            verified" and a staleness indicator reporting on whichever was
            touched last. Reach is preserved by the `rate-stale` alert
            (computeDashboard.ts), which routes to the Currency screen. */}

        {/* Safety net */}
        <div className="rounded-2xl p-6 space-y-4" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <p className="text-xs uppercase tracking-widest font-semibold" style={{ color: T.mute }}>{t("Safety net")}</p>
          <div className="grid grid-cols-2 gap-4 items-end">
            <div>
              <label htmlFor="ef-target-months" className="block text-xs mb-1.5" style={{ color: T.mute }}>{t("Target (months of essentials)")}</label>
              <NumberInput
                id="ef-target-months"
                className="w-full rounded-xl px-4 py-2.5 text-sm tabular-nums"
                style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none" }}
                inputMode="numeric" min={1} max={24} step={1}
                value={financials.emergencyFundTargetMonths}
                onChange={(raw) => {
                  // Same rule as the LBP-rate field above: only commit a
                  // real, in-range number. The old `parseInt(...) || 6`
                  // snapped back to 6 on every keystroke of clearing the
                  // field to retype, and typing digits before an existing
                  // value (instead of clearing it first) could silently
                  // clamp to 24 instead of the intended number, with no way
                  // to tell the commit didn't match what was typed.
                  const parsed = parseInt(raw, 10);
                  if (!isNaN(parsed) && parsed >= 1 && parsed <= 24) {
                    update({ emergencyFundTargetMonths: parsed, ...settingsEdited(financials, ["efTarget"]) });
                  }
                }}
              />
            </div>
            <div>
              <label htmlFor="ef-balance" className="block text-xs mb-1.5" style={{ color: T.mute }}>{t("Current balance ($)")}</label>
              <NumberInput
                id="ef-balance"
                className="w-full rounded-xl px-4 py-2.5 text-sm tabular-nums"
                style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none" }}
                inputMode="decimal" min={0} step={100}
                value={efBalanceInput ?? (efBalance || "")}
                onChange={setEfBalanceInput}
                onLeave={commitEfBalance}
                placeholder="0"
                aria-describedby={dashData.notCounted.safetyNet.length > 0 ? "ef-balance-left-out" : undefined}
              />
            </div>
          </div>
          {/* PR B2 (E3): a figure typed in the balance box is a correction against a balance that leaves these entries out.
              Full width under the two boxes, so the target box beside it stays level with it on a phone. */}
          {dashData.notCounted.safetyNet.length > 0 && (
            <div id="ef-balance-left-out" className="space-y-1">
              <NotCountedLine names={dashData.notCounted.safetyNet} className="text-[11px]" />
              <p className="text-[11px]" style={{ color: T.mute }}>{fixFirstSentence(dashData.notCounted.safetyNet)}</p>
            </div>
          )}
          <KeptInSelect
            id="ef-kept-in"
            label={<label htmlFor="ef-kept-in" className="block text-xs mb-1.5" style={{ color: T.mute }}>{KEPT_IN.safetyNetLabel}</label>}
            value={financials.safetyNetKeptIn}
            apart={KEPT_IN.safetyNetApart}
            financials={financials}
            onPick={(keptIn) => update({ safetyNetKeptIn: keptIn, ...settingsEdited(financials, ["efTarget"]) })}
          />
          {financials.income > 0 && (
            <div className="rounded-xl px-4 py-3 flex items-center justify-between" style={{ background: T.ink }}>
              <span className="text-xs" style={{ color: T.mute }}>{t("Target amount")}</span>
              <span className="text-sm font-medium tabular-nums" style={{ color: T.jade }}>
                {dollars(efTarget)}
              </span>
            </div>
          )}
        </div>

        {/* The budget-rule picker and the custom-percentage sliders moved to
            BudgetScreen on 2026-09-21 (2.4.129). Deliberately no copy and no
            link left here, matching the LBP rate's own move above: both
            surfaces WROTE (budgetRule, budgetCustomNeeds/Wants), and the
            second copy had already drifted -- this screen's sliders never
            cleared budgetSplitHealedAt/From, so editing the split here left
            BudgetScreen's heal notice standing and describing the user's own
            choice as the heal's doing (2.4.127 finding B). clearHealNotice
            lives in BudgetScreen; this screen had no knowledge of the stamp
            at all. Reach is preserved by the two `budget-<bucket>` alerts
            (computeDashboard.ts), which route to the Budget screen, and by
            Budget's own top-level nav entry. Nothing needed an unset state:
            `budgetRule ?? "50-30-20"` means the rule always has a value, so
            there is no unconfigured case for onboarding to shepherd -- and
            the onboarding checklist never had a budget step. */}

      </div>
    </main>
  );
}
