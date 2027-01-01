"use client";

import { spendingEffect, spentByBucket } from "../../lib/spending";
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import type { LocalFinancials } from "../../lib/localData";
import { activeTransactions, paydayOf, makeToUSDOn, debtPayoff, goalAchievement } from "../../lib/localData";
import { monthNamed, type computeDashboard } from "../../lib/computeDashboard";
import { NotCountedLine, IncompleteMonthLines } from "../MissingLines";
import { NetWorthDot, netWorthTooltipValue, useTooltipTrigger, type NetWorthPoint } from "../overview/netWorthMarks";
import { projectCompletion } from "../../lib/projections";
import { useTheme } from "../../contexts/ThemeContext";
import { SERIF, NUMS, money, type Screen } from "./shared";
import Donut from "../charts/Donut";
import { paydayToday, cycleKeyForISO, cycleLabel, cycleLabelLong, cycleTicks, ymKeyToCycleKey, periodNoun, asCycleKey, asCalendarKey, type CalendarKey } from "../../lib/period";
import { monthShort } from "../../lib/figures";
import { onward } from "../../lib/words";

/** A CALENDAR month -- see FinancialDashboard's copy of this. */
const ymStrLabel = (ym: CalendarKey) => {
  const [y, m] = ym.split("-").map(Number);
  return `${monthShort(m)} '${String(y).slice(2)}`;
};

function Beat({ eyebrow, children, color }: { eyebrow: string; children: React.ReactNode; color?: string }) {
  const T = useTheme();
  return (
    <div className="rounded-2xl p-6" style={{ background: T.panel, border: `1px solid ${color ?? T.line}` }}>
      <p className="text-[10px] uppercase tracking-widest mb-2" style={{ color: color ?? T.mute }}>{eyebrow}</p>
      {children}
    </div>
  );
}

export default function JourneyScreen({
  financials, dashData, onNavigate,
}: {
  financials: LocalFinancials;
  dashData: ReturnType<typeof computeDashboard>;
  onNavigate: (s: Screen) => void;
}) {
  const T = useTheme();
  const nwTrigger = useTooltipTrigger(); // TODO 152, PR B3b (N4): a tap opens the net-worth tooltip on a phone
  const firstName = (dashData.user.name || "You").split(" ")[0];
  const nwColor = dashData.netWorth.tierColor === "jade" ? T.jade : dashData.netWorth.tierColor === "brass" ? T.brass : dashData.netWorth.tierColor === "coral" ? T.coral : T.mute;

  // ── Net worth arc ────────────────────────────────────────────────
  const startDay = paydayOf(financials);
  // TODO 152, PR B (M5): a month stored as missing (a gap) has no figure, so it's no point of this arc. PR B3a (N5; owner,
  // 2026-12-03): nor one marked incomplete. The base is the earliest complete month before this one, named when it isn't the
  // first tracked month; none while this month's own figure leaves something out (C1).
  const nwBase = dashData.netWorthBase;
  const hasNwArc = nwBase.earliest !== null && !nwBase.incomplete;
  const nwFirst = hasNwArc ? nwBase.earliest!.value : null;
  const nwSince = hasNwArc && !nwBase.earliest!.firstTracked ? monthNamed(nwBase.earliest!.ym, dashData.anchor) : null;
  const nwLatest = dashData.netWorth.total;
  const nwChange = nwFirst !== null ? nwLatest - nwFirst : 0;

  // ── Savings-rate arc (reuses the same 6-month trend the Overview chart shows) ──
  // rateOf uses savingsContrib specifically (money actually put into the
  // Savings bucket), the exact same formula as month.savingsRatePct --
  // NOT income-minus-total-spend, which is unallocated leftover cash and
  // reads as ~0 for anyone who fully allocates their spend across Needs/
  // Wants/Savings, understating a real, on-target saver.
  const activeMonths = dashData.sixMonthTrend.filter((m) => m.income > 0);
  const rateOf = (m: { income: number; savingsContrib: number }) => Math.round((m.savingsContrib / m.income) * 100);
  const hasRateArc = activeMonths.length >= 2;
  const rateFirst = hasRateArc ? rateOf(activeMonths[0]) : null;
  const rateLatest = hasRateArc ? rateOf(activeMonths[activeMonths.length - 1]) : dashData.month.savingsRatePct > 0 ? Math.round(dashData.month.savingsRatePct) : null;
  const rateChartData = activeMonths.map((m) => ({ ymKey: m.ymKey, rate: rateOf(m) }));
  // ymKey is a CYCLE key in numeric form -- see FinancialDashboard's copy of
  // this pair. Tick gets the cycle's start date, tooltip the full range.
  const ymKeyTick = cycleTicks(rateChartData.map((m) => m.ymKey), startDay);
  const ymKeyFull = (k: number) => cycleLabelLong(ymKeyToCycleKey(k), startDay);

  // ── Category shift: earliest vs. latest calendar month with logged transactions ──
  // Plan J (merged in session 23, bafa688): each row at the rate in effect on its own day (rateOn, guarded), as the dashboard prices it;
  // this screen used today's rate for every row, past ones too.
  const toUSDOn = makeToUSDOn(financials);
  // Phase 2.6.3b: soft-deleted transactions excluded from both the
  // category-shift arc and the "transactions logged" milestone count below.
  const activeTx = activeTransactions(financials.transactions);
  const byMonth: Record<string, { needs: number; wants: number; savings: number }> = {};
  const rowsByMonth: Record<string, typeof activeTx> = {};
  for (const t of activeTx) {
    // This arc is specifically about the Needs/Wants/Savings spend mix --
    // one-off INCOME transactions aren't spend, and the old catch-all
    // (anything not NEEDS/WANTS landed in savings) would have miscounted
    // them as extra savings. TRANSFER (2.4.55) gets the same exclusion, for
    // the same reason -- it isn't a savings contribution just because it
    // isn't NEEDS/WANTS, and its amount can be negative (an incoming leg).
    // Session 19: the shared spending rule (lib/spending.ts): a change-back nets against Wants; income, transfers and other reimbursements stay out.
    if (!spendingEffect(t)) continue;
    const k = cycleKeyForISO(t.date, startDay);
    (rowsByMonth[k] ?? (rowsByMonth[k] = [])).push(t);
  }
  for (const [k, rows] of Object.entries(rowsByMonth)) byMonth[k] = spentByBucket(rows, (t) => toUSDOn(t.amount, t.currency, t.date));
  const txMonths = Object.keys(byMonth).sort();
  const pctOf = (b: { needs: number; wants: number; savings: number }) => {
    const total = b.needs + b.wants + b.savings;
    return total > 0 ? { wants: Math.round((b.wants / total) * 100), savings: Math.round((b.savings / total) * 100) } : null;
  };
  const hasCategoryArc = txMonths.length >= 2;
  const catFirst = hasCategoryArc ? pctOf(byMonth[txMonths[0]]) : null;
  const catLatest = hasCategoryArc ? pctOf(byMonth[txMonths[txMonths.length - 1]]) : null;
  const latestMonthKey = txMonths.length > 0 ? txMonths[txMonths.length - 1] : null;
  const latestMonthTotals = latestMonthKey ? byMonth[latestMonthKey] : null;
  // latestMonthKey is a CYCLE key (built from cycleKeyForISO above), so it
  // gets the cycle label, not the calendar one.
  const latestMonthLabel = latestMonthKey ? cycleLabel(asCycleKey(latestMonthKey), startDay) : null;

  // ── Milestones ───────────────────────────────────────────────────
  const totalTx = activeTx.length;
  const goalsAchieved = financials.goals.filter((g) => goalAchievement(g, financials).achieved).length; // Phase 2.8.3: the one rule, as debts below
  const debtsPaidOff = financials.debts.filter((d) => debtPayoff(d, financials.transactions, financials).paidOff).length; // DI-01 (session 30)

  // ── What's next: same EF pace math as the Projections page ─────────
  // 2.4.70: budgetTargets (income * pct), the same basis Projections' own
  // "At recommended pace" now uses. These two must not diverge: both run the
  // identical projectCompletion call and both render a safety-net completion
  // DATE, and the button directly below this one navigates the reader
  // straight to Projections -- so any difference in basis would hand the user
  // two different dates for the same question, one click apart.
  const efRate = dashData.budgetTargets.savings;
  // 2.4.81: dashData.anchor, not projectCompletion's defaulted `new Date()`.
  // This screen and Projections must answer the safety-net question from the
  // same instant as well as the same basis -- the button below navigates
  // straight there, so a drifted anchor would hand the reader two dates for
  // one question, one click apart.
  const efProjection = projectCompletion(dashData.emergencyFund.remaining, efRate, dashData.anchor);

  const started = hasNwArc || hasRateArc || hasCategoryArc || totalTx > 0;

  return (
    <main className="min-h-screen px-4 py-8 md:px-10" style={{ background: T.ink }}>
      <div className="max-w-2xl mx-auto space-y-5">

        <div>
          <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>ESSA</p>
          <h1 className="text-3xl mt-1" style={SERIF}>{firstName}&apos;s money story</h1>
          <p className="text-sm mt-2" style={{ color: T.mute }}>
            {started
              ? "A quick look back at how far things have come, and where they're headed."
              : "Every story starts with a first entry. Log a transaction or two, and this page starts filling in."}
          </p>
        </div>

        {/* Net worth arc */}
        <Beat eyebrow="Where you stand">
          {hasNwArc ? (
            <>
              <p className="text-xl leading-snug" style={SERIF}>
                {nwSince ? <>In {nwSince}, your first complete month, you were at</> : <>You started at</>} <span style={{ ...NUMS, color: T.mute }}>{money(nwFirst!)}</span>. Today you&apos;re at{" "}
                <span style={{ ...NUMS, color: nwChange >= 0 ? T.jade : T.coral }}>{money(nwLatest)}</span>.
              </p>
              <p className="text-sm mt-2" style={{ color: T.mute }}>
                That&apos;s {nwChange >= 0 ? "up" : "down"} <span style={{ color: nwChange >= 0 ? T.jade : T.coral, ...NUMS }}>{money(Math.abs(nwChange))}</span> since {nwSince ?? "your first tracked month"}, {nwChange >= 0 ? "real progress worth noticing." : "and now you know exactly where to focus."}
              </p>
            </>
          ) : (
            <p className="text-xl leading-snug" style={SERIF}>
              Right now your net worth is <span style={{ ...NUMS, color: nwLatest >= 0 ? T.jade : T.coral }}>{money(nwLatest)}</span>.{nwBase.incomplete && nwBase.earliest ? null : <> That&apos;s today&apos;s starting line, come back next month to see the first chapter.</>}{/* "month" is correct here and deliberately not the period noun: this sentence is about netWorthHistory, the one CALENDAR-keyed series (2.4.87), whose next point genuinely is a calendar month-end. C1 (B3a): with months behind it, it says no more than today's figure. */}
            </p>
          )}
          {(hasNwArc || nwBase.incomplete) && (
            <>
              {dashData.netWorthTrend.length >= 2 && paydayToday(startDay) > 1 && (
                <p className="text-[10px] mt-4" style={{ color: T.mute }}>
                  Calendar month-ends &mdash; net worth is a snapshot of a moment, so it is dated by the calendar, not by your {periodNoun(paydayToday(startDay))}.
                </p>
              )}
              {dashData.netWorthTrend.length >= 2 && (
                <div className="h-36 mt-4 -ms-2">
                  <ResponsiveContainer>
                    <LineChart data={dashData.netWorthTrend} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={T.line} strokeDasharray="2 6" vertical={false} />
                      <XAxis dataKey="ym" tickFormatter={ymStrLabel} tick={{ fill: T.mute, fontSize: 11 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: T.mute, fontSize: 11 }} axisLine={false} tickLine={false} width={54} />
                      <Tooltip
                        trigger={nwTrigger}
                        contentStyle={{ background: T.panelSoft, border: `1px solid ${T.line}`, borderRadius: 12, color: T.text }}
                        labelFormatter={(v) => ymStrLabel(asCalendarKey(String(v)))}
                        // TODO 152, PR B3b (N4): a marked month's tooltip names every entry; its dot is hollow.
                        formatter={(v: number, _n, item) => [netWorthTooltipValue(v, item?.payload as NetWorthPoint | undefined), "Net worth"]}
                      />
                      <Line type="monotone" dataKey="value" stroke={nwColor} strokeWidth={2} dot={(p: { key?: string; cx?: number; cy?: number; payload?: NetWorthPoint }) => <NetWorthDot key={p.key} cx={p.cx} cy={p.cy} payload={p.payload} color={nwColor} hollowFill={T.panel} />} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
              {dashData.netWorthTrend.length >= 2 && <IncompleteMonthLines points={dashData.netWorthTrend} />}
            </>
          )}
          <NotCountedLine names={[...dashData.notCounted.netWorth, ...dashData.notCounted.netWorthEntries]} />
        </Beat>

        {/* Savings rate arc */}
        <Beat eyebrow="Your saving habit">
          {hasRateArc && rateFirst !== null && rateLatest !== null ? (
            <>
              <p className="text-xl leading-snug" style={SERIF}>
                You went from saving <span style={{ ...NUMS, color: T.mute }}>{rateFirst}%</span> of your income to{" "}
                <span style={{ ...NUMS, color: T.jade }}>{rateLatest}%</span>.
              </p>
              <p className="text-sm mt-2" style={{ color: T.mute }}>
                {rateLatest > rateFirst
                  ? "That's the habit compounding: small, repeated choices adding up to something real."
                  : rateLatest === rateFirst
                  ? "Steady as it goes. Consistency is its own kind of win."
                  : "It slipped a bit, worth a look at what changed, not a reason to give up."}
              </p>
              <div className="h-36 mt-4 -ms-2">
                <ResponsiveContainer>
                  <LineChart data={rateChartData} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={T.line} strokeDasharray="2 6" vertical={false} />
                    <XAxis dataKey="ymKey" interval={0} tickFormatter={ymKeyTick} tick={{ fill: T.mute, fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: T.mute, fontSize: 11 }} axisLine={false} tickLine={false} width={40} tickFormatter={(v) => `${v}%`} />
                    <Tooltip
                      contentStyle={{ background: T.panelSoft, border: `1px solid ${T.line}`, borderRadius: 12, color: T.text }}
                      labelFormatter={(v) => ymKeyFull(Number(v))}
                      formatter={(v: number) => [`${v}%`, "Savings rate"]}
                    />
                    <Line type="monotone" dataKey="rate" stroke={T.jade} strokeWidth={2} dot={{ r: 3, fill: T.jade }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </>
          ) : rateLatest !== null ? (
            <p className="text-xl leading-snug" style={SERIF}>
              You&apos;re saving <span style={{ ...NUMS, color: T.jade }}>{rateLatest}%</span> of your income this {periodNoun(paydayToday(startDay))}. That&apos;s the number this story will track from here.
            </p>
          ) : (
            <p className="text-sm" style={{ color: T.mute }}>Log some income and spending to start tracking your saving habit here.</p>
          )}
        </Beat>

        {/* Category shift */}
        <Beat eyebrow="How your spending has shifted">
          {hasCategoryArc && catFirst && catLatest && (
            <>
              <p className="text-xl leading-snug" style={SERIF}>
                Wants went from <span style={{ ...NUMS, color: T.mute }}>{catFirst.wants}%</span> of your spending to{" "}
                <span style={{ ...NUMS, color: T.brass }}>{catLatest.wants}%</span>, and Savings from{" "}
                <span style={{ ...NUMS, color: T.mute }}>{catFirst.savings}%</span> to{" "}
                <span style={{ ...NUMS, color: T.jade }}>{catLatest.savings}%</span>.
              </p>
              {/* COPY-03: "more" only when the savings share actually grew (a
                  tie used to take this branch); "Wants crept up" when it fell,
                  or held while wants grew; neither when nothing moved. */}
              {(catLatest.savings !== catFirst.savings || catLatest.wants > catFirst.wants) && (
                <p className="text-sm mt-2" style={{ color: T.mute }}>
                  {catLatest.savings > catFirst.savings
                    ? "You're putting more of every dollar to work for your future than when you started."
                    : "Wants crept up a little. Not a crisis, just a pattern worth noticing next time you log a purchase."}
                </p>
              )}
            </>
          )}
          {latestMonthTotals && (latestMonthTotals.needs + latestMonthTotals.wants + latestMonthTotals.savings) > 0 ? (
            <div className={`flex items-center gap-6 flex-wrap ${hasCategoryArc ? "mt-5 pt-5" : ""}`} style={hasCategoryArc ? { borderTop: `1px solid ${T.line}` } : undefined}>
              <Donut
                segments={[
                  { value: latestMonthTotals.needs, color: T.sky, label: "Needs" },
                  { value: latestMonthTotals.wants, color: T.brass, label: "Wants" },
                  { value: latestMonthTotals.savings, color: T.jade, label: "Savings" },
                ]}
                trackColor={T.line}
                labelColor={T.text} sublabelColor={T.mute}
                size={110}
                thickness={16}
                centerLabel={money(latestMonthTotals.needs + latestMonthTotals.wants + latestMonthTotals.savings)}
                centerSublabel={latestMonthLabel ?? undefined}
              />
              <div className="flex-1 min-w-[160px] space-y-1.5 text-sm">
                <span className="flex items-center gap-2" style={{ color: T.mute }}><span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: T.sky }} /> Needs · <span style={{ color: T.text }}>{money(latestMonthTotals.needs)}</span></span>
                <span className="flex items-center gap-2" style={{ color: T.mute }}><span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: T.brass }} /> Wants · <span style={{ color: T.text }}>{money(latestMonthTotals.wants)}</span></span>
                <span className="flex items-center gap-2" style={{ color: T.mute }}><span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: T.jade }} /> Savings · <span style={{ color: T.text }}>{money(latestMonthTotals.savings)}</span></span>
              </div>
            </div>
          ) : !hasCategoryArc && (
            <p className="text-sm" style={{ color: T.mute }}>Once you&apos;ve logged transactions across a couple of months, this section shows how your Needs, Wants, and Savings mix has changed. See the full breakdown anytime in Transactions.</p>
          )}
        </Beat>

        {/* Milestones */}
        {(totalTx > 0 || goalsAchieved > 0 || debtsPaidOff > 0) && (
          <Beat eyebrow="Milestones so far">
            <div className="flex flex-wrap gap-4">
              {totalTx > 0 && (
                <div>
                  <p className="text-2xl" style={{ ...SERIF, ...NUMS, color: T.text }}>{totalTx}</p>
                  <p className="text-xs" style={{ color: T.mute }}>transaction{totalTx === 1 ? "" : "s"} logged</p>
                </div>
              )}
              {goalsAchieved > 0 && (
                <div>
                  <p className="text-2xl" style={{ ...SERIF, ...NUMS, color: T.jade }}>{goalsAchieved}</p>
                  <p className="text-xs" style={{ color: T.mute }}>goal{goalsAchieved === 1 ? "" : "s"} achieved</p>
                </div>
              )}
              {debtsPaidOff > 0 && (
                <div>
                  <p className="text-2xl" style={{ ...SERIF, ...NUMS, color: T.jade }}>{debtsPaidOff}</p>
                  <p className="text-xs" style={{ color: T.mute }}>debt{debtsPaidOff === 1 ? "" : "s"} paid off</p>
                </div>
              )}
              {dashData.emergencyFund.balance > 0 && (
                <div>
                  <p className="text-2xl" style={{ ...SERIF, ...NUMS, color: T.jade }}>{money(dashData.emergencyFund.balance)}</p>
                  <p className="text-xs" style={{ color: T.mute }}>built into your safety net</p>
                  <NotCountedLine names={dashData.notCounted.safetyNet} className="text-xs mt-1" />
                </div>
              )}
            </div>
          </Beat>
        )}

        {/* What's next */}
        <Beat eyebrow="What's next" color={T.brass}>
          {dashData.month.income <= 0 ? (
            <p className="text-sm" style={{ color: T.mute }}>Set your income to see where this story is headed.</p>
          ) : dashData.emergencyFund.targetAmount <= 0 ? (
            <p className="text-sm" style={{ color: T.mute }}>Set a needs percentage above 0% in Budget to see where this story is headed.</p>
          ) : efProjection.months === 0 ? (
            <p className="text-xl leading-snug" style={SERIF}>Your safety net is fully built. That&apos;s the foundation the rest of this story stands on.</p>
          ) : efProjection.months !== null ? (
            <>
              <p className="text-xl leading-snug" style={SERIF}>
                {/* COPY-04 (session 22; approved and merged in session 23, b173718): the pace is the budget's recommended savings (2.4.70), not the user's; it said "Keep this pace". */}
                Saving the recommended <span style={{ ...NUMS, color: T.brass }}>{money(efRate)}</span> each {periodNoun(paydayToday(paydayOf(financials)))}, your safety net is complete by <span style={{ ...NUMS, color: T.brass }}>{efProjection.dateDisplay}</span>.
              </p>
              <button
                onClick={() => onNavigate("projections")}
                className="text-xs font-semibold mt-3 transition-opacity"
                style={{ color: T.brass }}
              >
                See the full path to financial stability {onward()}
              </button>
            </>
          ) : (
            <p className="text-sm" style={{ color: T.mute }}>There&apos;s no monthly room left for this right now. The Projections page can help you see where to find it.</p>
          )}
        </Beat>

      </div>
    </main>
  );
}
