"use client";

/**
 * ESSA — Financial Dashboard
 * --------------------------
 * The Overview screen. It always receives its figures through the `data`
 * prop (computeDashboard runs entirely client-side). CODE-02: the old fetch
 * of a dashboard route the server never had, and its mock "demo data"
 * fallback, were removed.
 *
 * Design language: "ledger ink & brass" — deep green-ink surfaces,
 * brass for milestones, jade for progress, coral reserved for the few
 * places attention is genuinely needed. Engraved-serif numerals carry
 * the dates: this dashboard is about *time*, not guilt.
 */

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
// R17 (session 55): the charts and their library load after the first paint (charts.lazy.tsx).
import { CashFlowChart, NetWorthChart } from "./charts.lazy";
import { money } from "./overview/format";
import { savingsTargetNote, spendingBudgetNote } from "../lib/savingsTargetNote";
import { trackedShown } from "../lib/netWorthBreakdown";
import NetWorthHead from "./overview/NetWorthHead";
import { useTheme } from "../contexts/ThemeContext";
import PaydayPlanCard from "./overview/PaydayPlan";
import PaydayRateCheck from "./overview/PaydayRateCheck";
import PaydayCashCount from "./overview/PaydayCashCount";
import WeeklyRecapCard from "./overview/WeeklyRecap";
import { moneyEquals, type LocalFinancials, paydayOf } from "../lib/localData";
import { getLastSyncTime, serverCopyExists } from "../lib/syncService";
import { getSession } from "../lib/auth";
import { exportReminderState, snoozeExportReminder, weekRuleDue } from "../lib/exportReminder";
import { WEEK_RULE, weekRuleBrowser } from "../lib/weekRule";
import { downloadDataFile } from "../lib/exportData";
import { periodTotals, bucketDisplayState, monthSummary, monthSpentLine, monthLeftLine, type DashboardPayload } from "../lib/computeDashboard";
import OnboardingChecklist from "./OnboardingChecklist";
import { MissingRowLine, NotCountedLine, IncompleteMonthLines } from "./MissingLines";
import { cyclesEntriesLeftOut, goalFixSentence } from "../lib/missingEntries";
import { missingEdit } from "../lib/missing";
import { fmtCur, type Screen } from "./screens/shared";
import { useLoggedLink, LinkedNotice, FoundLine, foundLineId, choiceStyles, type LinkLogged } from "./LoggedLink";
import { LOGGED_TEXT, type LoggedEntry } from "../lib/alreadyLogged";
import AppFirstOpenNote from "./AppFirstOpenNote";
import StrongerKeyNote from "./StrongerKeyNote";
import { askLogCash } from "../lib/cashEntry";
import { attentionLines } from "../lib/attention";
import { currenciesLeftOut, leftOutLine } from "../lib/ratesLeftOut";
import { paydayToday,currentCycleKey, cycleKeyForISO, cycleLabel, cycleBounds, periodNoun, asCycleKey, type CycleKey } from "../lib/period";
import { onward, t, tn } from "../lib/words";
import { tx } from "./words";
import { bucketName, nextPeriod, thisPeriod } from "../lib/phrases";
import { fixed, gained, percent } from "../lib/figures";
const SERIF: React.CSSProperties = { fontFamily: "Georgia, 'Times New Roman', serif" };
const NUMS: React.CSSProperties = { fontVariantNumeric: "tabular-nums" };


// --------------------------- sub-views --------------------------- //

function HealthRing({ score, grade }: { score: number; grade: string }) {
  const T = useTheme();
  const color = score >= 80 ? T.jade : score >= 60 ? T.jade : score >= 40 ? T.brass : T.coral;
  const r     = 38;
  const circ  = 2 * Math.PI * r;
  const dash  = (score / 100) * circ;
  const gap   = circ - dash;
  return (
    <div className="relative w-40 h-40 mx-auto">
      <svg viewBox="0 0 100 100" className="w-full h-full" style={{ transform: "rotate(-90deg)" }}>
        <circle cx="50" cy="50" r={r} fill="none" stroke={T.line} strokeWidth="7" />
        <circle
          cx="50" cy="50" r={r} fill="none"
          stroke={color} strokeWidth="7" strokeLinecap="round"
          strokeDasharray={`${dash} ${gap}`}
          style={{ transition: "stroke-dasharray 1s ease" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 px-6">
        <span className="text-5xl font-medium tabular-nums" style={{ ...SERIF, color: T.text }}>{score}</span>
        <span className="text-[10px] tracking-widest uppercase text-center leading-tight" style={{ color }}>{grade}</span>
      </div>
    </div>
  );
}

function Bar({ pct, color }: { pct: number; color: string }) {
  const T = useTheme();
  return (
    <div className="h-2 rounded-full overflow-hidden" style={{ background: T.line }}>
      <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(100, pct)}%`, background: color }} />
    </div>
  );
}

function BucketRow({ share, actual, target, color, bucket, noun }: { share: number; actual: number; target: number; color: string; noun: string; bucket: "NEEDS" | "WANTS" | "SAVINGS" }) {
  const T = useTheme();
  const pct = target > 0 ? (actual / target) * 100 : 0;
  // budgetPace's own carve-outs (computeDashboard.ts), applied here too: a
  // target rolled to $0 by rollover isn't a real ceiling, and Savings is a
  // floor, not a ceiling -- it never reads "over".
  const state = bucketDisplayState(bucket, target, actual);
  const alarmed = state.kind === "over";
  return (
    <div>
      <div className="flex justify-between text-sm mb-1.5">
        <span style={{ color: T.text }}>{t("{bucket} · {percent}", { bucket: bucketName(bucket), percent: percent(share) })}</span>
        <span style={{ ...NUMS, color: T.mute }}>
          {money(actual)} <span style={{ color: T.line }}>/</span> {money(target)}
        </span>
      </div>
      <Bar pct={pct} color={alarmed ? T.coral : color} />
      <p className="text-xs mt-1" style={{ color: alarmed ? T.coral : T.mute }}>
        {state.kind === "zeroed"
          ? t("target rolled to {zero} {period}", { zero: money(0), period: thisPeriod(noun) })
          : state.kind === "met"
          ? t("target met")
          : state.kind === "over"
          ? t("{amount} over — carries into {period}'s target", { amount: money(state.over), period: nextPeriod(noun) })
          : bucket === "SAVINGS" ? t("{amount} to go", { amount: money(state.headroom) }) : t("{amount} of room left", { amount: money(state.headroom) })}
      </p>
    </div>
  );
}

function Panel({ title, children, className = "" }: { title?: string; children: React.ReactNode; className?: string }) {
  const T = useTheme();
  return (
    <section className={`rounded-2xl p-5 ${className}`} style={{ background: T.panel, border: `1px solid ${T.line}` }}>
      {title && <h2 className="text-xs uppercase tracking-widest mb-4" style={{ color: T.mute }}>{title}</h2>}
      {children}
    </section>
  );
}

// ---------------------------- screen ----------------------------- //

export default function FinancialDashboard({
  data, financials, onNavigate, onKeepRate, onConfirmRecurring, loggingRecurringIds, justConfirmedIds, found, onLink, onUnlink,
}: {
  data: DashboardPayload;
  /** 2.4.55 sub-phase 3 -- the raw ledger, needed only for the past-month
      review card below (periodTotals takes LocalFinancials, not the
      already-computed DashboardPayload). Optional: the past-month card
      simply doesn't render without it. */
  financials?: LocalFinancials;
  onNavigate?: (screen: Screen) => void;
  /** Payday rate check: "Keep it" for one currency's rate (the Currency screen's own confirm). */
  onKeepRate?: (code: string) => void;
  /** Confirms a recurring item's oldest outstanding cycle -- see the "Confirm" button on Renewing soon. Quick-confirm only here (defaults to the due date); date-override lives in My Finances' Recurring section. */
  onConfirmRecurring?: (recurringId: string) => void;
  /** Recurring item ids whose confirm write is currently in flight -- disables that item's button so a second click can't create a duplicate transaction while the first is still saving. */
  loggingRecurringIds?: Set<string>;
  /** Recurring item ids that just finished confirming, briefly, before their target moves on to the next cycle (2.4.30, finding 3). */
  justConfirmedIds?: Set<string>;
  /** TODO 124: the entry already logged by hand for each renewal's cycle (lib/alreadyLogged.ts), by item id. */
  found?: Record<string, LoggedEntry>;
  /** Links that entry to the cycle instead of logging a new payment ("Already logged"); and its Undo. */
  onLink?: LinkLogged;
  onUnlink?: LinkLogged;
}) {
  const T = useTheme();
  const router = useRouter();
  // App plan item 8: whose first-open note. Read in an effect, like the other session reads here.
  const [sessionUserId, setSessionUserId] = useState<string | null>(null);
  useEffect(() => { setSessionUserId(getSession()?.userId ?? null); }, []);
  const logged = useLoggedLink(onLink, onUnlink);

  // Recovery (the recovery-code flow on a lost/wiped device) only has
  // anything to recover if this account has pushed at least once -- with
  // no server copy, a valid recovery code still finds nothing. This is a
  // real gap for anyone using ESSA on exactly one device and never opening
  // Profile -- surfaced here rather than silently discovered the day it's
  // too late to matter. sessionStorage/localStorage read, so it's done in
  // an effect rather than during render.
  //
  // Session 10, item 5 (owner): said only when it's known there's no server
  // copy. No sync time here doesn't mean that: the time is per account since
  // DI-16 (one that synced under the old browser-wide time has none of its
  // own), and storage can refuse to save it. So the server is asked, and only
  // when the banner would otherwise show; a copy, or no answer, claims nothing.
  const [neverSynced, setNeverSynced] = useState(false);
  const wouldClaim = financials?.syncChoice?.enabled !== false && (data.month.income > 0 || data.hasLoggedTransactions);
  useEffect(() => {
    if (!wouldClaim) return;
    const s = getSession();
    if (!s || getLastSyncTime(s.userId) !== null) return;
    let live = true;
    void serverCopyExists(s.email).then((exists) => { if (live) setNeverSynced(exists === false); });
    return () => { live = false; };
  }, [wouldClaim]);

  // D3 (owner, 2026-11-05): with backup off, a reminder after 14 days without a download of the data
  // (lib/exportReminder.ts). Read in an effect: the times are kept in this browser. Wording approved (session 52).
  const backupOff = financials?.syncChoice?.enabled === false;
  // Where the browser deletes a site's data after 7 days away (Safari; lib/weekRule.ts), the warning about that takes the
  // reminder's place, from the first time there's something to lose.
  const [exportDue, setExportDue] = useState(false);
  const [weekRule, setWeekRule] = useState<string | null>(null);
  const somethingToLose = data.month.income > 0 || data.hasLoggedTransactions;
  useEffect(() => {
    const s = getSession();
    const browser = weekRuleBrowser();
    setWeekRule(s && backupOff && browser && somethingToLose && weekRuleDue(s.userId) ? browser : null);
    setExportDue(!!s && !browser && exportReminderState(s.userId, backupOff));
  }, [backupOff, somethingToLose]);

  // 2.4.55 sub-phase 3 -- past-month review. Deliberately NOT a
  // parameterized version of this whole live dashboard: health score,
  // alerts, upcoming renewals, and Balance Check are all now-concepts
  // (is EF currently funded, what's due next) that don't mean anything
  // for a closed past month, and reconstructing them historically would be
  // a much bigger, different feature nobody asked for. Empty string = no
  // selection, nothing extra shown -- Overview stays exactly as it always
  // has by default.
  const [selectedPastMonth, setSelectedPastMonth] = useState<CycleKey | "">("");
  const [pastPickerFocused, setPastPickerFocused] = useState(false); // A11Y-05: its focus ring
  // Dismissal is per-mount, not persisted: the banner already expires by
  // itself when the cycle advances, so persisting a flag would add a field
  // whose only job is to be cleaned up later.
  const [paydayBannerDismissed, setPaydayBannerDismissed] = useState(false);
  const [showAllAttention, setShowAllAttention] = useState(false);

  const { health, month, periodLabel, emergencyFund: ef, debt, goals, sixMonthTrend, encouragements, user, netWorth, streaks, budgetPace, netWorthTrend, upcomingRenewals, balanceChecks, budgetTargetPct, alerts, notCounted } = data;
  const attention = attentionLines(alerts);
  const comingUp    = upcomingRenewals.filter((r) => r.overdueCount === 0);
  const targets     = data.budgetTargets;
  const budgetLabel = data.budgetRule === "custom" ? t("Custom split") : data.budgetRule.replace(/-/g, " / ");

  // Every month with a real logged transaction, most recent first, current
  // month excluded (already shown live above). A month whose only activity
  // was grandfathered recurring accrual with zero actual transactions
  // logged won't appear here -- a narrow, pre-Phase-2.5 case, not worth the
  // extra complexity of also walking recurring history for this list.
  const startDay = paydayOf(financials ?? { });
  const currentYm = currentCycleKey(new Date(), startDay);
  const noun = periodNoun(paydayToday(startDay));
  const period = thisPeriod(noun);
  const name = user.name.split(" ")[0];
  const carriedNotes = {
    NEEDS: spendingBudgetNote(data.budgetTargets.needs, data.budgetRollover.needs, noun),
    WANTS: spendingBudgetNote(data.budgetTargets.wants, data.budgetRollover.wants, noun),
    SAVINGS: savingsTargetNote(data.budgetTargets.savings, data.budgetRollover.savings, noun),
  };
  const glance = monthSummary(month); // the PDF report reads the same figures
  const spentPastIncome = glance.spentPastIncome;
  const monthLeft = glance.left;
  const ratesLeftOut = financials ? currenciesLeftOut(financials, new Date()) : [];
  // TODO 171, PR 2: a change applies from a later period, so the note is for the first period under the new day: the
  // log's entry from this period. A copy with no log (a change made before it) still reads the stamp.
  const log = financials?.paydayLog;
  const firstUnderChange = log?.length
    ? log.some((e) => e.fromKey === currentYm && log.some((o) => o.fromKey < e.fromKey))
    : !!financials?.cycleStartDayChangedAt && cycleKeyForISO(financials.cycleStartDayChangedAt, startDay) === currentYm;
  const showPaydayBanner = !paydayBannerDismissed && paydayToday(startDay) > 1 && firstUnderChange;
  const pastMonths = financials
    ? Array.from(new Set((financials.transactions ?? []).filter((t) => t.deletedAt == null).map((t) => cycleKeyForISO(t.date, startDay))))
        .filter((ym) => ym !== currentYm)
        .sort()
        .reverse()
    : [];
  const pastMonthReview = financials && selectedPastMonth
    // The selected cycle's own first day, not the 1st of the calendar month
    // its key names -- periodTotals uses this as the recurring as-of.
    ? periodTotals(financials, selectedPastMonth, cycleBounds(selectedPastMonth, startDay).start)
    : null;
  const budgetPct   = {
    needs:   Math.round(targets.needs   / Math.max(month.income, 1) * 100),
    wants:   Math.round(targets.wants   / Math.max(month.income, 1) * 100),
    savings: Math.round(targets.savings / Math.max(month.income, 1) * 100),
  };

  return (
    <main className="min-h-screen px-4 py-8 md:px-10" style={{ background: T.ink, color: T.text }}>
      <div className="mx-auto max-w-6xl space-y-6">

        {/* Header */}
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-widest" style={{ color: T.mute }}>ESSA · {periodLabel}</p>
            <h1 className="text-3xl md:text-4xl mt-1" style={SERIF}>
              {moneyEquals(month.income, 0)
                ? t("Set your income to see the full picture, {name}.", { name })
                : budgetTargetPct.savings > 0 && month.savingsRatePct >= budgetTargetPct.savings
                ? tx("{name}, you saved {amount}, at or above your {percent} target.", { name, amount: <span style={{ color: T.jade }}>{money(month.savingsContrib)}</span>, percent: percent(budgetTargetPct.savings) })
                : month.netCashFlow > 0
                // COPY-07 (session 22; approved and merged in session 23, b173718): income minus spending so far, said so; it read "You kept $X this cycle" from the cycle's first minutes.
                ? tx("You've kept {amount} so far {period}, {name}. Every dollar counts.", { amount: <span style={{ color: T.brass }}>{money(month.netCashFlow)}</span>, period, name })
                // T3 (owner, session 33, DECISIONS_PENDING 15 (a); the owner's sentence): spending is Needs and
                // Wants. Within income, it was saving that went over, and the headline says so; otherwise the
                // exceeded figure is spending's alone.
                : month.needsSpend + month.wantsSpend <= month.income
                ? tx("You spent within your income {period}, {name}, but saving {saved} took {over} more than was left.", { period, name, saved: <span style={{ color: T.jade }}>{money(month.savingsContrib)}</span>, over: <span style={{ color: T.coral }}>{money(-month.netCashFlow)}</span> })
                : tx("Spending exceeded income by {amount} {period}, {name}. The plan below shows the path.", { amount: <span style={{ color: T.coral }}>{money(month.needsSpend + month.wantsSpend - month.income)}</span>, period, name })}
            </h1>
          </div>
          {/* Quick cash logging (owner, 23 Dec 2026; docs/plans/quick-cash.md): one tap to the cash entry. Wording is a draft. */}
          {onNavigate && financials && (
            <button
              type="button" onClick={askLogCash}
              className="text-sm font-semibold px-4 rounded-xl hover:opacity-90 transition-opacity"
              style={{ background: T.jade, color: T.ink, minHeight: 44 }}
            >
              {t("+ Log cash")}
            </button>
          )}
        </header>

        {/* Keeps showing until BOTH steps are actually done (not just "income
            set"), so a user who sets income first doesn't lose the nudge to
            log a transaction — it used to be gated on income === 0 alone and
            vanished the instant step 1 was done, even if step 2 wasn't. */}
        {/* App plan item 8: in the phone app, a first-open note on what the app's own copy means. */}
        {sessionUserId && (
          <AppFirstOpenNote userId={sessionUserId} backupOn={financials?.syncChoice?.enabled === true} onOpenProfile={() => router.push("/profile")} />
        )}
        {sessionUserId && <StrongerKeyNote userId={sessionUserId} onOpenProfile={() => router.push("/profile")} />}

        {onNavigate && !(month.income > 0 && data.hasLoggedTransactions) && (
          <OnboardingChecklist hasIncome={month.income > 0} hasTransactions={data.hasLoggedTransactions} onNavigate={onNavigate} />
        )}

        {/* Not part of `alerts` (computeDashboard is a pure function of
            LocalFinancials and has no way to know sync state) -- this reads
            localStorage directly instead. Sync is deliberately opt-in
            (see Privacy Policy), so this only ever warns, never auto-pushes. */}
        {/* COPY-05 (owner, 2026-09-30): with backup off, nothing prompts an
            upload -- the choice was made, and Profile already says what it
            means. On, or still undecided, the banner shows as before. */}
        {(exportDue || weekRule) && financials && (
          <div className="rounded-2xl px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-2" style={{ background: T.brass + "12", border: `1px solid ${T.brass}30` }}>
            <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: T.brass }} />
            <span className="text-sm flex-1 min-w-[12rem]" style={{ color: T.text }}>
              {weekRule ? WEEK_RULE.home(weekRule) : t("Backup is off, so your data is only on this device. Download a copy every couple of weeks to keep one safe.")}
            </span>
            <button
              onClick={() => { const s = getSession(); if (s) void downloadDataFile(financials, s.userId); setExportDue(false); setWeekRule(null); }}
              className="text-xs font-semibold px-3 py-1.5 rounded-lg hover:opacity-90 transition-opacity"
              style={{ background: T.brass, color: T.ink }}
            >
              {t("Download my data")}
            </button>
            {weekRule && (
              <button
                onClick={() => router.push("/profile")}
                className="text-xs font-semibold px-3 py-1.5 rounded-lg hover:opacity-90 transition-opacity"
                style={{ border: `1px solid ${T.brass}`, color: T.text }}
              >
                {WEEK_RULE.profile}
              </button>
            )}
            <button
              onClick={() => { const s = getSession(); if (s) snoozeExportReminder(s.userId); setExportDue(false); setWeekRule(null); }}
              className="text-xs px-2 py-1.5 rounded-lg transition-opacity"
              style={{ color: T.mute }}
            >
              {t("Not now")}
            </button>
          </div>
        )}

        {neverSynced && wouldClaim && (
          <button
            onClick={() => router.push("/profile")}
            className="w-full text-start transition-opacity"
          >
            <div
              className="flex items-center gap-2.5 rounded-2xl px-4 py-3"
              style={{ background: T.brass + "12", border: `1px solid ${T.brass}30` }}
            >
              <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: T.brass }} />
              <span className="text-sm flex-1" style={{ color: T.text }}>
                {t("This data has never been backed up. If this device is lost, it can't be recovered — go to Profile and push a backup.")}
              </span>
              <span className="text-xs flex-shrink-0" style={{ color: T.brass }}>{onward()}</span>
            </div>
          </button>
        )}

        {/* Payday just moved. Shown for the FIRST cycle under the new
            boundary only, and gated on a timestamp rather than a
            dismissed-flag: once the cycle key of the change no longer
            matches the current cycle key, the banner is gone on its own.
            That means no seen-flag to persist, no stale flag left behind if
            the payday changes again, and nothing to clean up later -- the
            same reasoning as cycleStartDayChangedAt being a stamp. It is
            still dismissible for the rest of that cycle. */}
        {showPaydayBanner && (
          <div className="rounded-2xl p-4 flex items-start gap-3" style={{ background: T.brass + "12", border: `1px solid ${T.brass}30` }}>
            <div className="flex-1">
              <p className="text-sm font-medium" style={{ color: T.text }}>{t("Your budget cycle now runs {dates}", { dates: periodLabel })}</p>
              <p className="text-xs mt-1" style={{ color: T.mute }}>
                {t("Your payday moved, so figures for this cycle are measured over that range. Past cycles keep their dates, and their figures stay as they were. Net worth stays dated by the calendar.")}
              </p>
            </div>
            <button
              type="button"
              aria-label={t("Dismiss")}
              className="text-xs px-2 py-1 rounded-lg"
              style={{ color: T.mute }}
              onClick={() => setPaydayBannerDismissed(true)}
            >
              &times;
            </button>
          </div>
        )}

        {/* Needs attention — the three most urgent things, any old rate, and
            the rest behind "Show N more" (lib/attention.ts), aggregated from
            signals that already exist elsewhere on this dashboard (budget
            pace, safety net, debt plan, upcoming renewals, balance checks)
            so noticing them doesn't require checking every card yourself. */}
        {alerts.length > 0 && (
          <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
            <h2 className="text-xs uppercase tracking-widest mb-3" style={{ color: T.mute }}>{t("Needs attention")}</h2>
            <div className="space-y-2">
              {[...attention.shown, ...(showAllAttention ? attention.hidden : [])].map((a) => {
                const color = a.severity === "critical" ? T.coral : T.brass;
                const body = (
                  <div
                    className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5"
                    style={{ background: color + "12", border: `1px solid ${color}30` }}
                  >
                    <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: color }} />
                    <span className="text-sm flex-1" style={{ color: T.text }}>{a.message}</span>
                    {onNavigate && <span className="text-xs flex-shrink-0" style={{ color }}>{onward()}</span>}
                  </div>
                );
                return onNavigate ? (
                  <button key={a.id} onClick={() => onNavigate(a.screen as Screen)} className="w-full text-start transition-opacity hover:opacity-80">
                    {body}
                  </button>
                ) : (
                  <div key={a.id}>{body}</div>
                );
              })}
              {attention.hidden.length > 0 && (
                <button
                  onClick={() => setShowAllAttention((v) => !v)}
                  aria-expanded={showAllAttention}
                  className="w-full text-xs font-semibold px-3 py-2 rounded-xl hover:opacity-90"
                  style={{ background: T.panelSoft, color: T.text, border: `1px solid ${T.line}` }}
                >
                  {showAllAttention ? t("Show fewer") : tn(attention.hidden.length, "Show {n} more", "Show {n} more")}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Month at a glance. TODO 152, PR B3a (M1): the line under it names this cycle's entries left out. */}
        {month.income > 0 && (<div>
          <div className="grid grid-cols-3 gap-3">
            {[
              { label: t("Income"),  value: money(month.income),        sub: period, color: T.text  },
              // T3 (owner, session 33; subline approved): Needs and Wants, as the past-month card below counts.
              // Past income, the share would round to 100% and hide the gap, so it says by how much.
              { label: t("Spent"),   value: money(glance.spent), sub: monthSpentLine(glance, money), color: spentPastIncome >= 0.5 ? T.coral : T.mute },
              { label: t("Saved"),   value: money(glance.saved), sub: t("{percent} rate", { percent: percent(glance.savedPct, 1) }), color: T.jade  },
            ].map(({ label, value, sub, color }) => (
              <div key={label} className="rounded-2xl px-4 py-4" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
                <p className="text-[10px] uppercase tracking-widest mb-2" style={{ color: T.mute }}>{label}</p>
                <p className="text-xl font-medium tabular-nums" style={{ ...SERIF, color }}>{value}</p>
                <p className="text-[10px] mt-1" style={{ color: T.mute }}>{sub}</p>
              </div>
            ))}
          </div>
          {/* Income minus Spent and Saved: what's left, or how far spending and saving went past the income. */}
          <p data-testid="month-left" className="text-xs mt-2 px-1" style={{ color: monthLeft <= -0.5 ? T.coral : T.mute }}>
            {monthLeftLine(glance, money)}
          </p>
          <NotCountedLine names={notCounted.month} />
          {ratesLeftOut.length > 0 && <p data-testid="rates-left-out" className="text-xs mt-2 px-1" style={{ color: T.mute }}>{leftOutLine(ratesLeftOut)}</p>}
        </div>)}

        {/* Past-month review (2.4.55 sub-phase 3) -- a closed month's own
            Income/Spent/Saved, reusing periodTotals (shared with
            Statistics' own this-month-vs-last-month comparison). Not a
            historical version of the cards above: health score, alerts,
            upcoming renewals, and Balance Check all describe a NOW state,
            not a specific month, so they stay exactly as they are and
            aren't reachable from here. */}
        {pastMonths.length > 0 && (
          <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <label htmlFor="past-month-select" className="text-xs uppercase tracking-widest" style={{ color: T.mute }}>
                {noun === "month" ? t("Review a past month") : t("Review a past cycle")}
              </label>
              <select
                id="past-month-select"
                value={selectedPastMonth}
                // A <select> yields a plain string; the option values are cycle keys
                // built from the transaction list, so this is a boundary cast.
                onChange={(e) => setSelectedPastMonth(e.target.value === "" ? "" : asCycleKey(e.target.value))}
                onFocus={() => setPastPickerFocused(true)}
                onBlur={() => setPastPickerFocused(false)}
                className="rounded-xl px-3 py-2 text-sm"
                // The outline is replaced by the same ring as MoneyInput's, not removed outright.
                style={{ background: T.panelSoft, border: `1px solid ${pastPickerFocused ? T.jade : T.line}`, boxShadow: pastPickerFocused ? `0 0 0 3px ${T.jade}28` : "none", color: T.text, outline: "none", colorScheme: "dark" }}
              >
                <option value="">{noun === "month" ? t("Select a month…") : t("Select a cycle…")}</option>
                {pastMonths.map((ym) => (
                  <option key={ym} value={ym}>{cycleLabel(ym, startDay)}</option>
                ))}
              </select>
            </div>
            {pastMonthReview && (
              <div className="grid grid-cols-3 gap-3 mt-4">
                {[
                  { label: t("Income"), value: money(pastMonthReview.income), color: T.text },
                  { label: t("Spent"),  value: money(pastMonthReview.needs + pastMonthReview.wants), color: T.mute },
                  { label: t("Saved"),  value: money(pastMonthReview.savings), color: T.jade },
                ].map(({ label, value, color }) => (
                  <div key={label} className="rounded-2xl px-4 py-4" style={{ background: T.panelSoft, border: `1px solid ${T.line}` }}>
                    <p className="text-[10px] uppercase tracking-widest mb-2" style={{ color: T.mute }}>{label}</p>
                    <p className="text-xl font-medium tabular-nums" style={{ ...SERIF, color }}>{value}</p>
                  </div>
                ))}
                <p className="col-span-3 text-[10px]" style={{ color: T.mute }}>
                  {t("Net: {amount} · {period}", { amount: money(pastMonthReview.income - pastMonthReview.needs - pastMonthReview.wants - pastMonthReview.savings), period: cycleLabel(asCycleKey(selectedPastMonth), startDay) })}
                </p>
                <NotCountedLine names={financials ? cyclesEntriesLeftOut(financials, [asCycleKey(selectedPastMonth)], startDay) : []} className="col-span-3 text-xs" />
              </div>
            )}
          </div>
        )}

        {/* Payday plan (docs/plans/payday-plan.md): the first days of each cycle. */}
        {financials && <PaydayPlanCard data={data} financials={financials} />}
        {/* Payday rate check (docs/plans/payday-rate-check.md): rates not checked since payday. */}
        {financials && onKeepRate && onNavigate && <PaydayRateCheck financials={financials} onKeep={onKeepRate} onChangeRate={() => onNavigate("currency" as Screen)} />}
        {/* Payday cash count (docs/plans/payday-cash-count.md): cash not counted since payday. */}
        {financials && onNavigate && <PaydayCashCount financials={financials} onCount={() => onNavigate("balancecheck")} />}
        {financials && <WeeklyRecapCard financials={financials} />}

        {/* Encouragements */}
        <div className="rounded-2xl px-5 py-4 space-y-1.5" style={{ background: T.panelSoft, borderInlineStart: `3px solid ${T.brass}` }}>
          {encouragements.map((e, i) => (
            <p key={i} className="text-sm" style={{ color: i === 0 ? T.text : T.mute }}>{e}</p>
          ))}
          {streaks.map((s) => (
            <p key={s.key} className="text-sm" style={{ color: T.jade }}>{s.message}</p>
          ))}
        </div>

        {/* Upcoming renewals */}
        {/* Session 52 (owner, R10): what is coming up. An overdue item is in the reminder and in Needs attention;
            it was said here a third time. */}
        {(comingUp.length > 0 || logged.linked) && (
          <div className="rounded-2xl px-5 py-4 flex flex-wrap gap-3" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
            <p className="text-xs uppercase tracking-widest flex-shrink-0 self-center" style={{ color: T.mute }}>{t("Renewing soon")}</p>
            {comingUp.map((r) => {
              const overdue = r.overdueCount > 0;
              // TODO 124: an entry logged by hand for this cycle: "Already logged" leads, Confirm is outlined (the reminder's rule).
              const entry = onLink ? found?.[r.id] : undefined;
              const { filled, outlined } = choiceStyles(T);
              return (
                <span
                  key={r.id}
                  className="text-xs ps-3 pe-1.5 py-1.5 rounded-full flex items-center gap-1.5"
                  style={overdue
                    ? { background: T.coral + "18", border: `1px solid ${T.coral}`, color: T.text }
                    : { background: T.panelSoft, border: `1px solid ${T.line}`, color: T.text }}
                >
                  <span>{r.emoji}</span>
                  <span>{r.name}</span>
                  <span className="whitespace-nowrap" style={{ color: T.mute }}>· {fmtCur(r.amount, r.currency)}</span>
                  <span className="whitespace-nowrap" style={{ color: overdue || r.dueInDays <= 2 ? T.coral : T.brass, fontWeight: overdue ? 600 : undefined }}>
                    · {overdue ? tn(r.overdueCount, "{n} overdue", "{n} overdue") : r.dueInDays === 0 ? t("today") : r.dueInDays === 1 ? t("tomorrow") : tn(r.dueInDays, "in {n}d", "in {n}d")}
                  </span>
                  {entry && (
                    <button
                      type="button"
                      onClick={() => logged.link(r.id, r.name, entry, r.dueDate)}
                      disabled={logged.busy}
                      aria-describedby={foundLineId("overview", r.id)}
                      className="text-[10px] font-semibold px-2 py-1 rounded-full transition-all hover:opacity-80 disabled:opacity-40"
                      style={filled}
                    >
                      {LOGGED_TEXT.already}
                    </button>
                  )}
                  {onConfirmRecurring && (
                    <button
                      onClick={() => { logged.clear(); onConfirmRecurring(r.id); }}
                      disabled={loggingRecurringIds?.has(r.id)}
                      className={`text-[10px] ${entry ? "" : "font-semibold "}px-2 py-1 rounded-full transition-all disabled:opacity-40 disabled:hover:opacity-40`}
                      style={entry ? outlined : { background: T.jade + "22", color: T.jade }}
                      title={t("Confirm this {name} payment", { name: r.name })}
                    >
                      {loggingRecurringIds?.has(r.id) ? t("Confirming…") : justConfirmedIds?.has(r.id) ? t("Confirmed ✓") : t("Confirm")}
                    </button>
                  )}
                </span>
              );
            })}
            {onLink && comingUp.map((r) => found?.[r.id] && (
              <FoundLine key={`found-${r.id}`} id={foundLineId("overview", r.id)} entry={found[r.id]} className="basis-full text-xs" />
            ))}
            {(logged.linked || (onLink && comingUp.some((r) => found?.[r.id]))) && (
              <LinkedNotice text={logged.linked?.text ?? ""} busy={logged.busy} onUndo={onUnlink ? logged.undo : undefined} className="basis-full" />
            )}
          </div>
        )}

        {/* Balance Check's reconciliation moved to its own page
            (BalanceCheckScreen) on 2026-09-13. It rendered here AND in
            InputPanel's Manage tab; a third copy was the trigger for
            consolidating rather than duplicating -- two surfaces rendering
            the same Mismatch/Matches verdict is how the cross-surface
            disagreements logged repeatedly in this project begin.

            Overview deliberately keeps two things and no more: the existing
            balance-check ALERT (computeDashboard.ts, >= $5 threshold, now
            routed to the new page), and the plain "expected" readout in the
            cash-flow panel below -- a figure, not a judgement, so there is
            no verdict here to disagree with the page. */}

        {/* Row 1: health · 50/30/20 · trend */}
        <div className="grid gap-6 md:grid-cols-3">
          <Panel title={t("Financial health")}>
            {/* ERR-06 (session 22; approved and merged in session 23, b173718): no score until there's something to score. */}
            {!health.measured ? (
              <div className="py-6 text-center">
                <p className="text-2xl" style={{ ...SERIF, color: T.text }}>{t("No score yet")}</p>
                <p className="text-xs mt-2" style={{ color: T.mute }}>{t("Your score appears once you've set your income and logged your first entry.")}</p>
              </div>
            ) : (<>
            <HealthRing score={health.score} grade={health.grade} />
            <div className="mt-4 space-y-3">
              {health.components.map((c) => {
                const col = c.score >= 70 ? T.jade : c.score >= 40 ? T.brass : T.coral;
                return (
                  <div key={c.key}>
                    <div className="flex justify-between items-baseline mb-1.5">
                      <span className="text-xs" style={{ color: T.mute }}>{c.label}</span>
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-sm font-semibold tabular-nums" style={{ color: col }}>{c.score}</span>
                        <span className="text-[9px]" style={{ color: T.mute }}>{t("/ {total}", { total: 100 })}</span>
                      </div>
                    </div>
                    <Bar pct={c.score} color={col} />
                    <p className="text-[10px] mt-1" style={{ color: T.mute }}>{c.detail}</p>
                  </div>
                );
              })}
            </div>
            </>)}
          </Panel>

          {/* Session 22, item 5c: with no income the panel holds one sentence, so it takes its own
              height instead of stretching to its row's tallest neighbour (a large empty box at desktop
              width). With income the three panels stay the same height, as before. */}
          <Panel title={t("Budget · {rule}", { rule: budgetLabel })} className={month.income > 0 ? "" : "self-start"}>
            {/* ERR-07 (session 21): these targets are income x the rule's
                percentage, so with no income all three are $0 and each bar read
                "target rolled to $0" -- rollover wording for an absent income.
                The Budget screen's own sentence for this case instead. */}
            {month.income > 0 ? (
            <div className="space-y-5">
              {/* 2.4.70: income * pct for this month, no rollover applied, so
                  each dollar figure reconciles against the percentage in its own
                  label and the three sum to income. Rollover is not removed --
                  budgetPace and its alerts still judge spend against the
                  rollover-adjusted target. */}
              <BucketRow noun={noun} share={budgetPct.needs}   actual={month.needsSpend}    target={data.budgetTargets.needs}   color={T.sky}   bucket="NEEDS" />
              <BucketRow noun={noun} share={budgetPct.wants}   actual={month.wantsSpend}    target={data.budgetTargets.wants}   color={T.brass} bucket="WANTS" />
              <BucketRow noun={noun} share={budgetPct.savings} actual={month.savingsContrib} target={data.budgetTargets.savings} color={T.jade}  bucket="SAVINGS" />
            </div>
            ) : (
              <p className="text-sm" style={{ color: T.mute }}>
                {tx("Set your monthly income in {setup} to see how your spending compares to this budget.", { setup: <strong style={{ color: T.text }}>{t("Setup")}</strong> })}
              </p>
            )}

            {/* Pace warnings — Copilot-style "on track to exceed" heads-up */}
            {budgetPace.filter((p) => p.status !== "ok").length > 0 && (
              <div className="mt-4 space-y-2">
                {budgetPace.filter((p) => p.status !== "ok").map((p) => (
                  <div
                    key={p.bucket}
                    className="rounded-xl px-3 py-2 text-xs"
                    style={{
                      background: p.status === "over" ? T.coral + "18" : T.brass + "18",
                      border: `1px solid ${p.status === "over" ? T.coral : T.brass}40`,
                      color: T.text,
                    }}
                  >
                    {p.message}
                    {carriedNotes[p.bucket] && <span data-testid={`${p.bucket.toLowerCase()}-target-note`} className="block mt-1" style={{ color: T.mute }}>{carriedNotes[p.bucket]}</span>}
                  </div>
                ))}
              </div>
            )}
            <p className="text-xs mt-5 pt-4" style={{ color: T.mute, borderTop: `1px solid ${T.line}` }}>
              {tx("Savings rate {period}: {percent} of income", { period, percent: <span style={{ ...NUMS, color: T.jade }}>{percent(month.savingsRatePct, 1)}</span> })}
            </p>
            {month.income > 0 && <NotCountedLine names={notCounted.month} />}
          </Panel>

          <Panel title={noun === "month" ? t("Cash flow · last 6 months") : t("Cash flow · last 6 cycles")}>
            <div className="h-56">
              <CashFlowChart data={sixMonthTrend} startDay={startDay} />
            </div>
            <NotCountedLine names={notCounted.sixMonths} />
            <p className="text-xs mt-2" style={{ color: T.mute }}>
              {t("The gap between the lines is your progress so far. {period} is still in progress, so its spend line will keep rising (and the gap will keep shrinking) as the rest of it gets logged.", { period: periodLabel })}
            </p>
            <div className="mt-4 pt-4" style={{ borderTop: `1px solid ${T.line}` }}>
              <div className="flex items-baseline justify-between">
                <span className="text-xs" style={{ color: T.mute }}>{t("Left {period} · income minus spending so far", { period })}</span>
                <span className="text-lg" style={{ ...SERIF, ...NUMS, color: month.netCashFlow >= 0 ? T.jade : T.coral }}>
                  {money(month.netCashFlow)}
                </span>
              </div>
              {balanceChecks.length > 0 && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3">
                  {balanceChecks.map((b) => (
                    <span key={b.id} className="text-xs" style={{ color: T.mute }}>
                      {tx("{name} (expected): {amount}", { name: b.name, amount: <span style={{ ...NUMS, color: T.text }}>{money(trackedShown(netWorth.breakdown, b.id))}</span> })}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </Panel>
        </div>

        {/* Row 2: debt countdown · emergency fund */}
        <div className="grid gap-6 md:grid-cols-2">
          <Panel title={user.payoffStrategy === "AVALANCHE" ? t("Debt freedom · avalanche strategy") : t("Debt freedom · snowball strategy")}>
            {debt.plan?.feasible && debt.plan.debtFreeDateDisplay ? (
              <>
                <p className="text-sm" style={{ color: T.mute }}>{t("At {amount}/month, your last payment lands", { amount: money(debt.plan.monthlyCommitment) })}</p>
                <p className="text-4xl md:text-5xl my-2" style={{ ...SERIF, ...NUMS, color: T.brass }}>
                  {debt.plan.debtFreeDateDisplay}
                </p>
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm mt-3" style={{ color: T.mute }}>
                  <span><span style={{ ...NUMS, color: T.text }}>{money(debt.totalBalance)}</span> {tn(debt.count, "remaining across {n} debt", "remaining across {n} debts")}</span>
                  <span>{tx("{months} to go", { months: <span style={{ ...NUMS, color: T.text }}>{tn(debt.plan.months, "{n} month", "{n} months")}</span> })}</span>
                  <span>{tx("lifetime interest {amount}", { amount: <span style={{ ...NUMS, color: T.text }}>{money(debt.plan.totalInterest)}</span> })}</span>
                </div>
              </>
            ) : moneyEquals(debt.totalBalance, 0) && notCounted.debtPlan.length === 0 ? (
              // totalBalance, not count — paid-off debts are kept in the
              // array for history (see computeDashboard.ts), so count alone
              // stays nonzero even once every debt is actually cleared.
              <p className="text-2xl" style={SERIF}>{t("No debts. Every dollar you earn already belongs to you. 🏁")}</p>
            ) : (
              <p className="text-sm" style={{ color: T.coral }}>{debt.plan?.warning ?? t("Add balances and rates to project your debt-free date.")}</p>
            )}
            <NotCountedLine names={notCounted.debtPlan} />
          </Panel>

          <Panel title={tn(ef.targetMonths, "Safety net · {n} month of essentials", "Safety net · {n} months of essentials")}>
            <div className="flex items-baseline justify-between">
              <p className="text-4xl" style={{ ...SERIF, ...NUMS }}>
                {fixed(ef.coverageMonths, 1)}<span className="text-lg" style={{ color: T.mute }}> {tn(ef.targetMonths, "/ {n} month", "/ {n} months")}</span>
              </p>
              <span className="text-sm" style={{ ...NUMS, color: T.jade }}>{percent(ef.pctFunded, 0)}</span>
            </div>
            <div className="mt-3"><Bar pct={ef.pctFunded} color={T.jade} /></div>
            <p className="text-xs mt-3" style={{ color: T.mute }}>
              {t("{amount} banked", { amount: money(ef.balance) })}
              {/* PR B2: never "fully funded" while an entry is left out of the safety net (it may have been a draw). */}
              {ef.targetAmount > 0 && ef.remaining <= 0 && notCounted.safetyNet.length > 0 ? null : <> ·{" "}
              {ef.targetAmount <= 0
                ? (month.income <= 0
                    ? t("set your income to calculate a real target")
                    // Needs% itself can no longer collapse this to $0 (custom
                    // splits are floored at MIN_SPLIT_PCT in localData.ts), so
                    // with real income the only other way targetAmount hits 0
                    // is an unset months-of-coverage target.
                    : t("set a target number of months in Setup to calculate a real target"))
                : ef.remaining > 0 ? t("{amount} to a fully funded net", { amount: money(ef.remaining) }) : t("fully funded, exhale")}</>}
            </p>
            <NotCountedLine names={notCounted.safetyNet} />
          </Panel>
        </div>

        {/* Row 3: Net worth */}
        {(() => {
          const nwColor = netWorth.tierColor === "jade" ? T.jade : netWorth.tierColor === "brass" ? T.brass : netWorth.tierColor === "coral" ? T.coral : T.mute;
          return (
            <Panel title={t("Net worth")}>
              <NetWorthHead netWorth={netWorth} onNavigate={onNavigate}>
                <div>
                  <p className="text-5xl font-medium" style={{ ...SERIF, ...NUMS, color: netWorth.total >= 0 ? T.jade : T.coral }}>
                    {netWorth.total >= 0 ? gained(money(netWorth.total)) : money(netWorth.total)}
                  </p>
                  <NotCountedLine names={[...notCounted.netWorth, ...notCounted.netWorthEntries]} />
                  {netWorth.tier && (
                    <span
                      className="inline-block mt-2 text-xs px-2.5 py-1 rounded-full font-medium"
                      style={{ background: nwColor + "18", color: nwColor, border: `1px solid ${nwColor}40` }}
                    >
                      {netWorth.tier}
                    </span>
                  )}
                </div>
              </NetWorthHead>

              {netWorthTrend.length >= 2 && paydayToday(startDay) > 1 && (
                <p className="text-[10px] mb-1" style={{ color: T.mute }}>
                  {t("Calendar month-ends — net worth is a snapshot of a moment, so it is dated by the calendar, not by your cycle.")}
                </p>
              )}
              {netWorthTrend.length >= 2 && (
                <div className="h-40 mb-2">
                  <NetWorthChart data={netWorthTrend} color={nwColor} />
                </div>
              )}
              {/* TODO 152, PR B3b (N4): each month in the chart marked incomplete, in words (a chart isn't read aloud). */}
              {netWorthTrend.length >= 2 && <div className="mb-2"><IncompleteMonthLines points={netWorthTrend} /></div>}

              <div className="space-y-2 pt-4" style={{ borderTop: `1px solid ${T.line}` }}>
                <p className="text-[10px] uppercase tracking-widest mb-2" style={{ color: T.mute }}>{t("To grow your net worth")}</p>
                {/* Item 4a (owner's sentence, session 25): with no income set there's no tier to advise on. */}
                {!netWorth.tier && <p className="text-sm" style={{ color: T.mute }}>{t("Set your monthly income to see where your net worth stands.")}</p>}
                {netWorth.suggestions.map((s, i) => (
                  <p key={i} className="text-sm flex gap-2" style={{ color: i === 0 ? T.text : T.mute }}>
                    <span style={{ color: nwColor, flexShrink: 0 }}>{onward()}</span>
                    {s}
                  </p>
                ))}
              </div>
            </Panel>
          );
        })()}

        {/* Row 4: goals */}
        <Panel title={t("Goals & milestones")}>
          <div className="grid gap-4 sm:grid-cols-2">
            {goals.map((g) => {
              // T5 (session 32 review): paused and achieved first, as the Goals screen's badge reads them
              // (GoalsScreen.tsx); neither has a schedule to keep. Phase 2.8.3: achieved is the one rule
              // (goalAchievement), not the rounded percent (99.5% saved isn't achieved).
              const achieved = !g.paused && g.achieved;
              const color = g.paused ? T.mute : achieved || g.projection.onTrack ? T.jade : T.brass;
              if (g.missing) return (
              <div key={g.id} className="rounded-xl p-4" style={{ background: T.panelSoft, border: `1px solid ${T.line}` }}>
                <p className="font-medium">{g.emoji} {g.name}</p>
                {g.currentAmount !== null && <p className="text-xs mt-2" style={{ ...NUMS, color: T.mute }}>{t("{amount} saved", { amount: fmtCur(g.currentAmount, g.currency) })}</p>}
                <MissingRowLine text={missingEdit()} className="text-xs mt-2" />
              </div>
              );
              return (
              <div key={g.id} className="rounded-xl p-4" style={{ background: T.panelSoft, border: `1px solid ${T.line}` }}>
                <div className="flex justify-between items-start gap-2">
                  <p className="font-medium">{g.emoji} {g.name}</p>
                  <span
                    className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full whitespace-nowrap"
                    style={{ border: `1px solid ${color}`, color }}
                  >
                    {g.paused ? t("paused") : achieved ? t("achieved!") : g.projection.onTrack ? t("on pace") : t("behind pace")}
                  </span>
                </div>
                <div className="mt-3"><Bar pct={g.projection.pctComplete} color={T.brass} /></div>
                <div className="flex justify-between text-xs mt-2" style={{ color: T.mute }}>
                  <span style={NUMS}>{t("{amount} of {target}", { amount: fmtCur(g.currentAmount, g.currency), target: fmtCur(g.targetAmount, g.currency) })}</span>
                  <span style={NUMS}>{percent(g.projection.pctComplete, 0)}</span>
                </div>
                <NotCountedLine names={g.leftOut} />
                {/* TODO 152 (owner, 2026-12-03): at its target with an entry left out, what to fix, not "$0.00/mo". */}
                {!g.paused && !achieved && g.leftOut.length > 0 && g.projection.requiredMonthly === 0 ? (
                  <p className="text-xs mt-2" style={{ color: T.text }}>{goalFixSentence(g.leftOut)}</p>
                ) : !g.paused && !achieved && (
                  <p className="text-xs mt-2" style={{ color: T.text }}>
                    {tx("{rate} keeps this on schedule for {date}", { rate: <span style={{ ...NUMS, color: T.brass }}>{t("{amount}/mo", { amount: fmtCur(g.projection.requiredMonthly, g.currency) })}</span>, date: g.projection.targetDateDisplay })}
                  </p>
                )}
              </div>
              );
            })}
            {goals.length === 0 && (
              <p className="text-sm" style={{ color: T.mute }}>{t("An empty canvas. Add your first milestone and the math starts working for you.")}</p>
            )}
          </div>
        </Panel>
      </div>
    </main>
  );
}
