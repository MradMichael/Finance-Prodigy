"use client";

import type { LocalFinancials } from "../../lib/localData";
import { nextOccurrence, dayAfter, isRecurringActive, recurringPaidSoFar, paydayOf, makeToUSDLive, fmtDate } from "../../lib/localData";
import { periodTotals, type computeDashboard } from "../../lib/computeDashboard";
import { useTheme } from "../../contexts/ThemeContext";
import { useScrollFocus } from "../useScrollFocus";
import { SERIF, NUMS, money } from "./shared";
import { paydayToday,currentCycleKey, periodBefore, cycleBounds, cycleLabel, ymKeyToCycleKey, periodNoun } from "../../lib/period";
import { calendarDayOf } from "../../lib/calendarDay";
import { usualMonthKept } from "../../lib/affordability";
import { usualMonth, usualSentence, USUAL_TEXT } from "../../lib/usualMonth";
import { pricesOverTime, priceSentence, PRICES_TEXT } from "../../lib/pricesOverTime";
import { isMissing } from "../../lib/amount";
import { cyclesEntriesLeftOut } from "../../lib/missingEntries";
import { NotCountedLine } from "../MissingLines";
import type { Payday } from "../../lib/period";
import { t, tn } from "../../lib/words";
import { gained } from "../../lib/figures";


/**
 * Neither caller is a chart tick -- one is a flex row at 10px, the other a
 * table cell -- so both take the full range rather than the tick form.
 */
function fmtYmKey(ymKey: number, startDay: Payday): string {
  return cycleLabel(ymKeyToCycleKey(ymKey), startDay);
}

/** What the forecast carries forward: one finished period's leftover, or the average of a few. */
function forecastLead(noun: string, finished: number, its: { worth: string; kept: string }): string {
  if (finished === 1) return noun === "month" ? t("Today's net worth ({worth}) carried forward at your usual month: {kept}, what you didn't spend in your last finished month, savings included. A directional estimate, not a plan — see Projections for debt/goal payoff timing.", its) : t("Today's net worth ({worth}) carried forward at your usual cycle: {kept}, what you didn't spend in your last finished cycle, savings included. A directional estimate, not a plan — see Projections for debt/goal payoff timing.", its);
  const values = { ...its, n: finished };
  return noun === "month" ? t("Today's net worth ({worth}) carried forward at your usual month: {kept}, what you didn't spend on average in your last {n} finished months, savings included. A directional estimate, not a plan — see Projections for debt/goal payoff timing.", values) : t("Today's net worth ({worth}) carried forward at your usual cycle: {kept}, what you didn't spend on average in your last {n} finished cycles, savings included. A directional estimate, not a plan — see Projections for debt/goal payoff timing.", values);
}

export default function StatisticsScreen({
  financials, dashData,
}: {
  financials: LocalFinancials;
  dashData: ReturnType<typeof computeDashboard>;
}) {
  const T = useTheme();
  const tableScrollRef = useScrollFocus(); // A11Y-05: the wide table scrolls sideways
  const startDay = paydayOf(financials);
  const noun = periodNoun(paydayToday(startDay));
  const toUSD = makeToUSDLive(financials);
  const now = new Date();
  const usual = usualMonth(financials, now); // F5 (session 60; approved session 61)
  const prices = pricesOverTime(financials, now);

  // ── Cash flow trend + table (same underlying data, two views) ──────
  const trend = dashData.sixMonthTrend;
  const trendMax = Math.max(1, ...trend.map((m) => Math.max(m.income, m.spend)));
  // sixMonthTrend is always a fixed 6-month window (never an empty array,
  // even for a brand-new account), so the "trend.length === 0" checks below
  // used to never actually fire -- a zero-state audit (2026-08-31) found a
  // wall of six $0-in/$0-out rows shown silently instead. Checking for real
  // activity, not array length, matches JourneyScreen's own pattern for the
  // identical "nothing logged yet" case right next to this screen in the nav.
  const hasTrendActivity = trend.some((m) => m.income > 0 || m.spend > 0);

  // ── Period comparison: this month vs last month, transactions +
  // recurring blended in (matching how every other screen treats "this
  // month's real numbers"). ──
  const thisYm = currentCycleKey(now, startDay);
  const lastYm = periodBefore(thisYm, startDay);
  // The previous cycle's OWN first day, not the 1st of the previous calendar
  // month. periodTotals uses this as the recurring as-of, and under a 27th
  // payday "1 Aug" is not inside the cycle that began 27 Aug at all.
  const lastMonthDate = cycleBounds(lastYm, startDay).start;

  // 2.4.55 sub-phase 3: periodTotals moved to computeDashboard.ts (shared
  // with Overview's new past-month card) -- a genuine, deliberate behavior
  // change comes with it, not a like-for-like extraction: LBP transactions
  // now convert at the rate in effect during the reviewed month, not
  // today's flat rate, matching every other historized total on this same
  // screen (the trend chart right above). See periodTotals's own doc
  // comment in computeDashboard.ts.
  const thisMonth = periodTotals(financials, thisYm, now);
  const lastMonth = periodTotals(financials, lastYm, lastMonthDate);
  const delta = (a: number, b: number) => a - b;
  const comparisonRows: { spending?: true; label: string; a: number; b: number }[] = [
    { label: t("Income"), a: thisMonth.income, b: lastMonth.income },
    { spending: true, label: t("Needs"), a: thisMonth.needs, b: lastMonth.needs },
    { spending: true, label: t("Wants"), a: thisMonth.wants, b: lastMonth.wants },
    { label: t("Savings"), a: thisMonth.savings, b: lastMonth.savings },
    // AUD-09 (external audit, 2026-08-28): omitted savings, overstating Net
    // by exactly the savings amount and disagreeing with the canonical
    // dashData.month.netCashFlow (income - needs - wants - savings).
    { label: t("Net"), a: thisMonth.income - thisMonth.needs - thisMonth.wants - thisMonth.savings, b: lastMonth.income - lastMonth.needs - lastMonth.wants - lastMonth.savings },
  ];
  const hasComparisonActivity = comparisonRows.some((r) => r.a !== 0 || r.b !== 0);

  // ── Planned payments timeline: next 30 days, every occurrence (not
  // just the next one) for items that repeat more than once in that
  // window -- 6 occurrences per item is a generous cap against a
  // pathological weekly/biweekly item looping past the window forever. ──
  const TIMELINE_DAYS = 30;
  const timelineEnd = new Date(now.getTime() + TIMELINE_DAYS * 24 * 3600 * 1000);
  const timeline: { key: string; name: string; emoji: string; amountUSD: number; date: Date }[] = [];
  for (const r of financials.recurring ?? []) {
    if (isMissing(r.amount)) continue; // TODO 152: nothing to show for a missing amount
    if (!isRecurringActive(r, now)) continue;
    let cursor = calendarDayOf(now);
    // A capped bill's payments come out of what is still owed, so its last one can be smaller.
    let owed = r.totalAmount != null && r.totalAmount > 0 ? Math.max(0, r.totalAmount - recurringPaidSoFar(r, financials.transactions, financials)) : Infinity;
    for (let i = 0; i < 6 && owed > 0; i++) {
      const next = nextOccurrence(r, cursor);
      if (!next || next > timelineEnd) break;
      const amount = Math.min(r.amount, owed);
      owed -= amount;
      timeline.push({ key: `${r.id}-${i}`, name: r.name, emoji: r.emoji, amountUSD: toUSD(amount, r.currency), date: next });
      cursor = dayAfter(next);
    }
  }
  timeline.sort((a, b) => a.date.getTime() - b.date.getTime());
  const timelineTotal = timeline.reduce((s, due) => s + due.amountUSD, 0);

  // ── Balance forecast: a light, directional projection (current net
  // worth carried forward at what a usual month keeps) -- distinct
  // from Projections' detailed debt/goal payoff planning, which already
  // covers "when will X be paid off," not "where does my overall number
  // trend." ──
  const currentNetWorth = dashData.netWorth.total;
  const usualKept = usualMonthKept(trend);
  const forecastCheckpoints = usualKept === null ? [] : [3, 6, 12].map((months) => ({ months, projected: currentNetWorth + usualKept.kept * months }));

  return (
    <main className="min-h-screen px-4 py-8 md:px-10" style={{ background: T.ink }}>
      <div className="max-w-3xl mx-auto space-y-6">

        <div>
          <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>ESSA</p>
          <h1 className="text-3xl mt-1" style={SERIF}>{t("Statistics")}</h1>
          <p className="text-sm mt-2" style={{ color: T.mute }}>{t("Trends, comparisons, and what's coming — all in USD.")}</p>
        </div>

        {/* Cash flow trend */}
        <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <p className="text-xs uppercase tracking-widest mb-4" style={{ color: T.mute }}>{t("Cash flow trend")}</p>
          {!hasTrendActivity ? (
            <p className="text-sm" style={{ color: T.mute }}>{t("Once you've logged income and spending, this fills in with your last 6 months.")}</p>
          ) : (
            <div className="space-y-3">
              {trend.map((m) => (
                <div key={m.ymKey}>
                  <div className="flex justify-between text-[10px] mb-1" style={{ color: T.mute }}>
                    <span>{fmtYmKey(m.ymKey, startDay)}</span>
                    <span>{t("{income} in · {spent} out", { income: money(m.income), spent: money(m.spend) })}</span>
                  </div>
                  <div className="relative h-2 rounded-full overflow-hidden" style={{ background: T.line }}>
                    <div className="absolute inset-y-0 start-0 rounded-full" style={{ width: `${(m.income / trendMax) * 100}%`, background: T.jade }} />
                  </div>
                  <div className="relative h-2 rounded-full overflow-hidden mt-1" style={{ background: T.line }}>
                    <div className="absolute inset-y-0 start-0 rounded-full" style={{ width: `${(m.spend / trendMax) * 100}%`, background: T.coral }} />
                  </div>
                </div>
              ))}
              <div className="flex gap-4 text-[10px] pt-1" style={{ color: T.mute }}>
                <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ background: T.jade }} /> {t("Income")}</span>
                <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ background: T.coral }} /> {t("Spent")}</span>
              </div>
            </div>
          )}
          {/* TODO 152, PR B3a (M1): the entries in these six left out of them. */}
          <NotCountedLine names={dashData.notCounted.sixMonths} className="text-xs mt-3" />
        </div>

        {/* Period comparison */}
        <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <p className="text-xs uppercase tracking-widest mb-1" style={{ color: T.mute }}>{noun === "month" ? t("This month vs. last month") : t("This cycle vs. last cycle")}</p>
          {/* THE ONE SITE WHERE THE EXPLICIT RANGE DOES NOT FIT the caption
              itself: two full ranges ("27 SEP - 26 OCT VS. 27 AUG - 26 SEP")
              at text-xs uppercase tracking-widest is ~300px and wraps badly
              in this card on a phone. Rather than fall back to naming the
              months -- which is the form rejected for claiming the wrong
              month -- the caption names neither, and the ranges go on their
              own line below where there is room for them. Absent entirely at
              startDay 1, where "this month" is already unambiguous. */}
          {paydayToday(startDay) > 1 && (
            <p className="text-[10px] mb-4" style={{ color: T.mute }}>{t("{now} vs {before}", { now: cycleLabel(thisYm, startDay), before: cycleLabel(lastYm, startDay) })}</p>
          )}
          {!hasComparisonActivity ? (
            <p className="text-sm" style={{ color: T.mute }}>{noun === "month" ? t("Once you've logged a month or two, this compares them side by side.") : t("Once you've logged a cycle or two, this compares them side by side.")}</p>
          ) : (
          <div className="space-y-2.5">
            {comparisonRows.map((row) => {
              const d = delta(row.a, row.b);
              const goodIsUp = !row.spending; // spending down is the "good" direction
              const deltaColor = d === 0 ? T.mute : (d > 0) === goodIsUp ? T.jade : T.coral;
              return (
                <div key={row.label} className="flex items-center justify-between text-sm">
                  <span style={{ color: T.mute }}>{row.label}</span>
                  <span className="tabular-nums" style={{ ...NUMS }}>
                    <span style={{ color: T.text }}>{money(row.a)}</span>
                    <span style={{ color: T.mute }}> {t("vs {amount}", { amount: money(row.b) })} </span>
                    <span style={{ color: deltaColor }}>({d >= 0 ? gained(money(d)) : money(d)})</span>
                  </span>
                </div>
              );
            })}
          </div>
          )}
          <NotCountedLine names={cyclesEntriesLeftOut(financials, [lastYm, thisYm], startDay)} className="text-xs mt-3" />
        </div>

        {/* Your usual month (ROADMAP Phase 6, F5; session 60, approved in session 61): this period so far against the average of the
            three before it, and at most three lines for a category well above it. lib/usualMonth.ts has the rule. */}
        <section className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <h2 className="text-xs uppercase tracking-widest mb-1" style={{ color: T.mute }}>{USUAL_TEXT.heading(usual.noun)}</h2>
          {!usual.ready ? (
            <p className="text-sm" style={{ color: T.mute }}>{USUAL_TEXT.empty(usual.noun)}</p>
          ) : (
            <>
              <p className="text-xs mb-3" style={{ color: T.mute }}>{USUAL_TEXT.lead(usual.noun)}</p>
              <ul className="space-y-1.5 mb-4">
                {usual.observations.length === 0 ? (
                  <li className="text-sm" style={{ color: T.mute }}>{USUAL_TEXT.none(usual.noun)}</li>
                ) : usual.observations.map((o) => (
                  <li key={o.label} className="text-sm" style={{ ...NUMS, color: T.text }}>{usualSentence(o, usual.noun)}</li>
                ))}
              </ul>
              <table className="w-full text-sm" style={NUMS}>
                <thead>
                  <tr>
                    <td />
                    <th scope="col" className="text-end font-normal text-xs pb-1" style={{ color: T.mute }}>{USUAL_TEXT.soFar}</th>
                    <th scope="col" className="text-end font-normal text-xs pb-1 ps-3" style={{ color: T.mute }}>{USUAL_TEXT.usual}</th>
                  </tr>
                </thead>
                <tbody>
                  {usual.rows.map((r) => (
                    <tr key={r.key}>
                      <th scope="row" className="text-start font-normal py-0.5" style={{ color: T.text }}>{r.label}</th>
                      <td className="text-end py-0.5" style={{ color: T.text }}>{money(r.soFar)}</td>
                      <td className="text-end py-0.5 ps-3" style={{ color: T.mute }}>{money(r.usual)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {/* This period and the three before it. */}
          <NotCountedLine names={cyclesEntriesLeftOut(financials, [0, 1, 2, 3].map((i) => periodBefore(thisYm, startDay, i)), startDay)} className="text-xs mt-3" />
        </section>

        {/* Your prices over time (docs/plans/prices-over-time.md): each usual category, the first three of the last 12
            finished periods against the latest three. lib/pricesOverTime.ts has the rule. */}
        <section aria-labelledby="prices-heading" className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <h2 id="prices-heading" className="text-xs uppercase tracking-widest mb-1" style={{ color: T.mute }}>{PRICES_TEXT.heading}</h2>
          {!prices.ready ? (
            <p className="text-sm" style={{ color: T.mute }}>{PRICES_TEXT.empty(prices.noun)}</p>
          ) : (
            <>
              <p className="text-xs mb-3" style={{ color: T.mute }}>{PRICES_TEXT.lead(prices.noun, prices.periods)}</p>
              {prices.rows.length === 0 ? (
                <p className="text-sm" style={{ color: T.mute }}>{PRICES_TEXT.none}</p>
              ) : (
                <ul className="space-y-2.5">
                  {prices.rows.map((r) => {
                    const top = Math.max(...r.values, 0.01);
                    return (
                      <li key={r.key} className="text-sm" style={{ ...NUMS, color: T.text }}>
                        <p>{priceSentence(r, prices.noun)}</p>
                        <div aria-hidden="true" dir="ltr" className="flex items-end gap-0.5 h-5 mt-1">
                          {r.values.map((v, i) => (
                            <span key={i} className="flex-1 rounded-sm" style={{ height: `${Math.max(8, (v / top) * 100)}%`, background: i >= r.values.length - 3 ? T.brass : T.line }} />
                          ))}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </section>

        {/* Planned payments timeline */}
        <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <div className="flex items-center justify-between mb-4">
            <p className="text-xs uppercase tracking-widest" style={{ color: T.mute }}>{t("Planned payments, next {n} days", { n: TIMELINE_DAYS })}</p>
            {timeline.length > 0 && <span className="text-xs tabular-nums" style={{ color: T.brass }}>{t("{amount} total", { amount: money(timelineTotal) })}</span>}
          </div>
          {timeline.length === 0 ? (
            <p className="text-sm" style={{ color: T.mute }}>{t("Nothing recurring due in the next {n} days.", { n: TIMELINE_DAYS })}</p>
          ) : (
            <div className="space-y-2">
              {timeline.map((due) => (
                <div key={due.key} className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2" style={{ color: T.text }}>
                    {due.emoji} {due.name}
                    <span className="text-[10px]" style={{ color: T.mute }}>
                      {/* An occurrence is a UTC-midnight calendar day: its UTC date is the day (TIME-08); DD/MM/YYYY (Q26). */}
                      {fmtDate(due.date.toISOString().slice(0, 10))}
                    </span>
                  </span>
                  <span className="tabular-nums" style={{ color: T.mute }}>{money(due.amountUSD)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Balance forecast */}
        <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <p className="text-xs uppercase tracking-widest mb-1" style={{ color: T.mute }}>{t("Net worth forecast")}</p>
          {usualKept === null ? (
            <p className="text-sm" style={{ color: T.mute }}>{noun === "month" ? t("Your forecast shows once you've finished a month with income and spending logged.") : t("Your forecast shows once you've finished a cycle with income and spending logged.")}</p>
          ) : (<>
          <p className="text-[11px] mb-4" style={{ color: T.mute }}>
            {forecastLead(noun, usualKept.cycles.length, { worth: money(currentNetWorth), kept: usualKept.kept >= 0 ? gained(money(usualKept.kept)) : money(usualKept.kept) })}
          </p>
          <div className="grid grid-cols-3 gap-3">
            {forecastCheckpoints.map((c) => (
              <div key={c.months} className="rounded-xl px-3 py-3" style={{ background: T.ink }}>
                <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>{tn(c.months, "{n} months", "{n} months")}</p>
                <p className="text-base font-medium tabular-nums mt-0.5" style={{ ...SERIF, color: c.projected >= currentNetWorth ? T.jade : T.coral }}>{money(c.projected)}</p>
              </div>
            ))}
          </div>
          <NotCountedLine names={cyclesEntriesLeftOut(financials, usualKept.cycles.map(ymKeyToCycleKey), startDay)} className="text-xs mt-3" />
          </>)}
        </div>

        {/* Cash flow table / monthly book */}
        <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <p className="text-xs uppercase tracking-widest mb-4" style={{ color: T.mute }}>{t("Monthly book (USD)")}</p>
          {!hasTrendActivity ? (
            <p className="text-sm" style={{ color: T.mute }}>{noun === "month" ? t("Once you've logged income and spending, each month's book appears here.") : t("Once you've logged income and spending, each cycle's book appears here.")}</p>
          ) : (
            <div ref={tableScrollRef} className="overflow-x-auto">
              <table className="w-full text-xs" style={{ borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: `1px solid ${T.line}` }}>
                    <th className="text-start py-2 pe-3 font-normal uppercase tracking-wider" style={{ color: T.mute }}>{t("Month")}</th>
                    <th className="text-end py-2 px-3 font-normal uppercase tracking-wider" style={{ color: T.mute }}>{t("Income")}</th>
                    <th className="text-end py-2 px-3 font-normal uppercase tracking-wider" style={{ color: T.mute }}>{t("Spent")}</th>
                    <th className="text-end py-2 px-3 font-normal uppercase tracking-wider" style={{ color: T.mute }}>{t("Saved")}</th>
                    <th className="text-end py-2 ps-3 font-normal uppercase tracking-wider" style={{ color: T.mute }}>{t("Net")}</th>
                  </tr>
                </thead>
                <tbody>
                  {trend.map((m) => {
                    const net = m.income - m.spend;
                    return (
                      <tr key={m.ymKey} style={{ borderBottom: `1px solid ${T.line}` }}>
                        <td className="py-2 pe-3" style={{ color: T.text }}>{fmtYmKey(m.ymKey, startDay)}</td>
                        <td className="text-end py-2 px-3 tabular-nums" style={{ color: T.jade }}>{money(m.income)}</td>
                        <td className="text-end py-2 px-3 tabular-nums" style={{ color: T.coral }}>{money(m.spend)}</td>
                        <td className="text-end py-2 px-3 tabular-nums" style={{ color: T.text }}>{money(m.savingsContrib)}</td>
                        <td className="text-end py-2 ps-3 tabular-nums font-medium" style={{ color: net >= 0 ? T.jade : T.coral }}>{net >= 0 ? gained(money(net)) : money(net)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

      </div>
    </main>
  );
}
