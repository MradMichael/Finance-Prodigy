"use client";

import { categoryKey, spentByBucket, spentByCategory, spendingEffect, totalSpent } from "../../lib/spending";
import { useState } from "react";
import type { LocalFinancials, StoredRecurring } from "../../lib/localData";
import { FREQ_LABELS, fmtDate, historizedRecurringContribution, categoryLabel as categoryLabelShared, categoryIcon as categoryIconShared, activeTransactions, cycleMonthDivergence, purgeTransaction, undeleteTransaction, paydayOf, todayISO, makeToUSDOn, makeToUSDLive } from "../../lib/localData";
import { restorable } from "../../lib/recentlyDeleted";
import DeletedItems from "../DeletedItems";
import { useTheme } from "../../contexts/ThemeContext";
import { SERIF, NUMS, money, fmtCur, entryFigure } from "./shared";
import Donut from "../charts/Donut";
import { fmtForeign } from "../../lib/foreignCash";
import { missingEdit } from "../../lib/missing";
import { MissingRowLine, NotCountedLine } from "../MissingLines";
import { leftOutAmong } from "../../lib/missingEntries";
import {currentCycleKey, cycleKeyForISO, cycleLabel, cycleBounds, periodBefore, isInCycle, asCycleKey, type CycleKey } from "../../lib/period";
import type { Payday } from "../../lib/period";
import { t } from "../../lib/words";

type TrendPeriod = "monthly" | "quarterly" | "yearly";
type BucketTotals = { needs: number; wants: number; savings: number };

/** YYYY-MM / YYYY-Q# / YYYY grouping key for a transaction date, depending on the selected trend period. */
function periodKey(dateStr: string, mode: TrendPeriod, startDay: Payday): string {
  // All three branches now derive from the cycle key, not a raw calendar
  // slice -- so quarters and years are built out of the user's own periods
  // rather than calendar ones. Identical at startDay 1. At any other value a
  // transaction in the tail of December lands in the cycle that began in
  // December, and therefore in that cycle's quarter and year, which is the
  // consistent answer even though "Q4" is nominally a calendar word.
  // Flagged rather than assumed: this is a judgement, and the alternative
  // (cycle months, calendar quarters) would put two period concepts in one
  // control.
  const [y, m] = cycleKeyForISO(dateStr, startDay).split("-");
  if (mode === "yearly") return y;
  if (mode === "quarterly") return `${y}-Q${Math.ceil(parseInt(m, 10) / 3)}`;
  return `${y}-${m}`;
}

function periodLabel(key: string, mode: TrendPeriod, startDay: Payday): string {
  if (mode === "yearly") return key;
  if (mode === "quarterly") { const [year, quarter] = key.split("-Q"); return t("Q{quarter} {year}", { quarter, year }); }
  // Monthly keys are CYCLE keys, so they are named as an explicit range
  // ("27 Sep - 26 Oct") rather than by the month the key carries -- which
  // for a 27th payday would be mostly the wrong month. Collapses to a plain
  // month name at startDay 1.
  return cycleLabel(key as CycleKey, startDay);
}

/** Every calendar month (YYYY-MM) a period key covers: one for "monthly", three for "quarterly", twelve for "yearly". Recurring bills don't create a transaction row each month, so a period's real total needs each covered month evaluated separately, not just the period's own key. */
function monthsInPeriod(key: string, mode: TrendPeriod): CycleKey[] {
  // `key` is already a cycle key in monthly mode; quarterly/yearly keys are
  // a different (display-only) grouping that this expands back into them.
  if (mode === "monthly") return [asCycleKey(key)];
  if (mode === "quarterly") {
    const [y, q] = key.split("-Q");
    const startMonth = (parseInt(q, 10) - 1) * 3 + 1;
    return [0, 1, 2].map((i) => asCycleKey(`${y}-${String(startMonth + i).padStart(2, "0")}`));
  }
  return Array.from({ length: 12 }, (_, i) => asCycleKey(`${key}-${String(i + 1).padStart(2, "0")}`));
}

/**
 * Recurring items' monthly-equivalent contribution for one calendar month,
 * by bucket. Mirrors computeDashboard's own convention: the current month
 * is evaluated as of today (so a mid-month start/end is reflected exactly
 * like the dashboard's own totals), any other month as of its first day
 * (all that matters for a past/future month is whether the item was
 * active then at all).
 */
function recurringForMonth(recurring: StoredRecurring[], ym: CycleKey, currentYm: CycleKey, toUSD: (n: number, cur?: string) => number, startDay: Payday): BucketTotals {
  // 2.4.93's fifth and sixth as-of dates. `new Date(`${ym}-01T00:00:00`)` was
  // the 1st of the key's calendar month, which is not the cycle's first day
  // at any payday past the 1st -- cycle 2026-07 at startDay 27 runs 27 Jul -
  // 26 Aug, so the anchor sat 26 days before it, inside the previous cycle.
  // Bidirectional: an item starting mid-cycle read inactive (undercount), an
  // item that ended before the payday read active (overcount).
  // cycleBounds(...).start is what :139 and :195 in this same file already
  // use -- the convention, not a new one.
  const asOf = ym === currentYm ? new Date() : cycleBounds(ym, startDay).start;
  const out: BucketTotals = { needs: 0, wants: 0, savings: 0 };
  for (const r of recurring) {
    const usd = toUSD(historizedRecurringContribution(r, ym, asOf, startDay), r.currency);
    if (r.bucket === "NEEDS") out.needs += usd;
    else if (r.bucket === "WANTS") out.wants += usd;
    else out.savings += usd;
  }
  return out;
}

export default function TransactionsScreen({ financials, onChange, onEdit }: { financials: LocalFinancials; onChange: (f: LocalFinancials) => void; onEdit: (id: string) => void }) {
  const T = useTheme();
  const startDay = paydayOf(financials);
  // Defaults to the current month, not "All time" -- that's what a user is
  // actually managing day to day; "All time" is a choice to make, not the
  // thing they see first (owner's live-use report, 2026-09-01).
  const [filter, setFilter] = useState<CycleKey | "all">(currentCycleKey(new Date(), startDay));
  const [monthPickerFocused, setMonthPickerFocused] = useState(false); // its focus ring (session 9, as A11Y-05)
  const [query,  setQuery]  = useState("");
  const [donutView, setDonutView] = useState<"type" | "category">("type");
  // Phase 2.6.3b: "Recently deleted" -- always-visible entry point (the pill
  // renders even at 0), so the recovery path is discoverable by anyone
  // looking at this screen, not just someone who already knows it exists.
  const [showDeleted, setShowDeleted] = useState(false);

  const toUSD   = makeToUSDLive(financials);
  // Plan J (merged in session 23, bafa688): each row at the rate in effect on its own day, as the dashboard prices it; this screen used today's rate for every row, past ones too.
  const toUSDOn = makeToUSDOn(financials);

  // Every normal read on this screen (totals, search, trends, the month
  // list) is meant to see only active transactions -- a soft-deleted one
  // must vanish from here exactly the way the old hard-delete made it
  // vanish. The deleted-only view below reads financials.transactions
  // directly instead.
  const allTx  = activeTransactions(financials.transactions).sort((a, b) => b.date.localeCompare(a.date));
  const deletedTx = financials.transactions
    .filter((t) => t.deletedAt != null)
    .sort((a, b) => (b.deletedAt as string).localeCompare(a.deletedAt as string));
  // The pill badge counts what's actually actionable -- a purged row has
  // nothing left to restore, so counting it would inflate "N things you
  // might want to check" with entries that aren't things anymore.
  const deletedItems = restorable(financials);
  const restorableCount = deletedTx.filter((t) => t.purgedAt == null).length + deletedItems.length;

  // DI-14: a revival at a new generation, so the restore survives a merge
  // with a device that still holds the deleted copy (undeleteTransaction).
  function restoreTransaction(txId: string) {
    onChange(undeleteTransaction(financials, txId, new Date().toISOString()));
  }

  // Scrubs the payload, keeps the row -- see purgeTransaction's own doc
  // comment in localData.ts for why this can't be a real removal without
  // risking Phase 2.7's future merge silently resurrecting it.
  function purgeTransactionPermanently(txId: string) {
    onChange({
      ...financials,
      transactions: financials.transactions.map((t) => t.id !== txId ? t : purgeTransaction(t)),
    });
  }
  const recurring = financials.recurring ?? [];
  const currentYm = currentCycleKey(new Date(), startDay);
  // Months where at least one recurring item was active, independent of the
  // search query below -- feeds the month dropdown so a recurring-only
  // month (rent/tuition auto-debited, nothing else logged) can still be
  // selected. Bounded to the last 24 months back from now (matches the
  // history cap used elsewhere) so a years-old recurring start date can't
  // produce an unbounded list.
  const recurActiveMonths: CycleKey[] = [];
  {
    // Walked by cycle key. Stepping a Date anchored on the 1st and
    // re-deriving the key would land one cycle early at any payday past the
    // 1st, because the 1st is before the payday -- the same defect fixed in
    // computeDashboard's three month-walks this phase.
    for (let i = 0; i < 24; i++) {
      const mo = periodBefore(currentYm, startDay, i);
      const asOf = mo === currentYm ? new Date() : cycleBounds(mo, startDay).start;
      if (recurring.some((r) => toUSD(historizedRecurringContribution(r, mo, asOf, startDay), r.currency) > 0)) recurActiveMonths.push(mo);
    }
  }
  // currentYm is always included, even with zero transactions and zero
  // recurring activity -- the filter now defaults to it, and a brand-new
  // account's month dropdown must have a real option matching that default,
  // not just fall back to whatever the browser does with an unmatched
  // <select> value.
  const months = Array.from(new Set([...allTx.map((t) => cycleKeyForISO(t.date, startDay)), ...recurActiveMonths, currentYm])).sort().reverse();

  const q = query.trim().toLowerCase();
  const matchesQuery = (t: (typeof allTx)[number]) => {
    if (!q) return true;
    return (
      t.description.toLowerCase().includes(q)
      || (t.amount !== null && String(t.amount).includes(q)) // TODO 152, PR B: a missing amount matches no figure
      || (t.amount !== null && toUSDOn(t.amount, t.currency, t.date).toFixed(2).includes(q))
      || t.bucket.toLowerCase().includes(q)
      || (t.cardLabel ?? "").toLowerCase().includes(q)
      || (t.paymentNote ?? "").toLowerCase().includes(q)
    );
  };
  const filtered = (filter === "all" ? allTx : allTx.filter((t) => isInCycle(t.date, filter, startDay))).filter(matchesQuery);
  // Recurring bills don't create a transaction row, so a specific month's
  // real totals need their monthly-equivalent added in (matches how the
  // Overview dashboard already blends the two). Deliberately skipped for
  // "all time" — summing a recurring item's contribution across its whole
  // active history is a different, fuzzier question than "what did this
  // month cost."
  const recurForFilter: BucketTotals = filter !== "all"
    ? recurringForMonth(recurring, filter, currentYm, toUSD, startDay)
    : { needs: 0, wants: 0, savings: 0 };

  // Every one of this page's month labels is a CYCLE label now -- the month
  // picker, the donut's centre, the "Where it went" caption and each group
  // header. Collapses to "Sep 2026" at startDay 1, so nothing moves for an
  // account with no payday set.
  //
  // Checked rather than assumed for the tightest of them, the donut centre:
  // the hole is size - 2*thickness = 100px and the caption renders at 10px,
  // where "27 Sep - 26 Oct" is about 75px. It fits on one line.
  const fmtMo = (ym: CycleKey) => cycleLabel(ym, startDay);
  const grouped = filtered.reduce<Record<string, typeof allTx>>((acc, t) => {
    const k = cycleKeyForISO(t.date, startDay);
    (acc[k] = acc[k] ?? []).push(t);
    return acc;
  }, {});
  const BC = { NEEDS: T.sky, WANTS: T.brass, SAVINGS: T.jade, INCOME: T.jade, TRANSFER: T.mute } as const;
  const BL = { NEEDS: t("Needs"), WANTS: t("Wants"), SAVINGS: t("Savings"), INCOME: t("Income"), TRANSFER: t("Transfer") };

  // Recurring items already fed the bucket-summary totals and category
  // trends above, but never appeared as rows here -- someone scanning the
  // month's list for "did my tuition payment show up" would never find it,
  // even though it was already counted in every total on this page.
  function recurringRowsForMonth(mo: CycleKey) {
    const asOf = mo === currentYm ? new Date() : cycleBounds(mo, startDay).start;
    return recurring
      .map((r) => ({ r, usd: toUSD(historizedRecurringContribution(r, mo, asOf, startDay), r.currency) }))
      .filter(({ usd }) => usd > 0)
      .filter(({ r }) => !q || r.name.toLowerCase().includes(q) || r.bucket.toLowerCase().includes(q));
  }

  // A month with only recurring bills (rent, tuition, ...) and nothing
  // manually logged never got a key in `grouped` above, so it silently
  // never appeared in this list at all, even though the total at the top of
  // this page already counted it. Seed an empty group for any such month
  // (that still matches the current search) so its recurring rows below
  // actually render.
  const recurOnlyCandidates = filter !== "all" ? [filter] : recurActiveMonths;
  for (const mo of recurOnlyCandidates) {
    if (!grouped[mo] && recurringRowsForMonth(mo).length > 0) grouped[mo] = [];
  }

  // Same totals the bucket-summary cards use (logged transactions in the
  // current filter + that filter's recurring contribution), reshaped for
  // the donut below so the chart and the cards never disagree.
  // Session 19: the shared spending rule (lib/spending.ts): a change-back nets against Wants; income, transfers and other reimbursements stay out.
  const filteredSpent = spentByBucket(filtered, (t) => toUSDOn(t.amount, t.currency, t.date));
  const bucketBreakdown = (["NEEDS", "WANTS", "SAVINGS"] as const).map((b) => {
    const txSum = b === "NEEDS" ? filteredSpent.needs : b === "WANTS" ? filteredSpent.wants : filteredSpent.savings;
    const recurSum = b === "NEEDS" ? recurForFilter.needs : b === "WANTS" ? recurForFilter.wants : recurForFilter.savings;
    return { bucket: b, value: txSum + recurSum };
  });
  const bucketTotal = bucketBreakdown.reduce((s, b) => s + b.value, 0);
  // TODO 152, PR B3a (M1): the entries in this filter left out of its figures, in the ledger's order (as every screen names
  // them; this list is sorted by date).
  const inFilter = new Set(filtered.map((t) => t.id));
  const leftOutHere = leftOutAmong((financials.transactions ?? []).filter((t) => inFilter.has(t.id)), financials.customCategories);

  // Finer-grained than bucket -- same "spend only" scope as bucketBreakdown
  // above (INCOME excluded, recurring blended in only for a specific month,
  // never for "all time"), just grouped by the optional category tag
  // instead. A handful of theme-derived swatches cycle if there are more
  // distinct categories in use than colors, same tradeoff the app already
  // makes elsewhere rather than introducing off-brand hues.
  const categoryBreakdown = (() => {
    const totals = new Map<string, number>();
    const bump = (key: string, amt: number) => totals.set(key, (totals.get(key) ?? 0) + amt);
    // Session 19: the shared spending rule (lib/spending.ts): a change-back nets against Wants; income, transfers and other reimbursements stay out.
    for (const [key, amt] of spentByCategory(filtered, (t) => toUSDOn(t.amount, t.currency, t.date))) bump(key, amt);
    if (filter !== "all") {
      // Same anchor defect as recurringForMonth above (2.4.93). This site was
      // missed by the sweep that fixed :139/:195 and by the one that found
      // :65, so it is the second miss on the same shape in the same file.
      const asOf = filter === currentYm ? new Date() : cycleBounds(filter, startDay).start;
      for (const r of recurring) {
        const amt = toUSD(historizedRecurringContribution(r, filter, asOf, startDay), r.currency);
        if (amt > 0) bump(categoryKey(r.category), amt);
      }
    }
    return Array.from(totals.entries())
      .map(([key, value]) => ({ key, value }))
      .sort((a, b) => b.value - a.value);
  })();
  const categoryTotal = categoryBreakdown.reduce((s, c) => s + c.value, 0);
  const categoryLabel = (key: string) => categoryLabelShared(key, financials.customCategories);
  const categoryIcon  = (key: string) => categoryIconShared(key, financials.customCategories);
  const categoryColors = [T.jade, T.brass, T.sky, T.coral, T.jade + "80", T.brass + "80", T.sky + "80", T.coral + "80", T.mute];

  // Category trends: % of spend in each bucket per period, across ALL
  // history (not the search/month filter above, which is about finding one
  // transaction, not seeing the long-run pattern).
  const [trendPeriod, setTrendPeriod] = useState<TrendPeriod>("monthly");
  const trendCap = trendPeriod === "yearly" ? 5 : 6;
  const trendData = (() => {
    const byPeriod: Record<string, BucketTotals> = {};
    const rowsByPeriod: Record<string, typeof allTx> = {};
    for (const t of allTx) {
      // Trends are specifically the Needs/Wants/Savings spend mix -- INCOME
      // transactions aren't spend, and the old catch-all would have
      // miscounted them as extra savings. TRANSFER (2.4.55) excluded too --
      // not spend, and its amount can be negative (an incoming leg).
      // Session 19: the shared spending rule (lib/spending.ts): a change-back nets against Wants; income, transfers and other reimbursements stay out.
      if (!spendingEffect(t)) continue;
      const k = periodKey(t.date, trendPeriod, startDay);
      (rowsByPeriod[k] ?? (rowsByPeriod[k] = [])).push(t);
    }
    for (const [k, rows] of Object.entries(rowsByPeriod)) byPeriod[k] = spentByBucket(rows, (t) => toUSDOn(t.amount, t.currency, t.date));
    // Always include the current period even with zero logged transactions
    // so far, otherwise a period with only recurring bills and nothing
    // manually logged yet would silently vanish from the trend entirely.
    // TIME-02: the LOCAL day, or the new period is missing for the first hours after midnight east of UTC.
    const currentKey = periodKey(todayISO(), trendPeriod, startDay);
    const periodKeys = Array.from(new Set([...Object.keys(byPeriod), currentKey])).sort().reverse().slice(0, trendCap).reverse();
    // allTx is sorted newest-first, so the last entry is the earliest
    // logged transaction. Recurring still accrues for every month it's
    // been active (matching budgetRollover/sixMonthTrend elsewhere), but
    // only from that earliest real month onward -- otherwise a recurring
    // item with an old startDate retroactively balloons a period like
    // Yearly with months of accrual the account never actually experienced,
    // producing a Needs/Wants/Savings mix that disagrees sharply with
    // Monthly for no reason a user logged.
    // MIXED before Phase 2a: compared with `ym < earliestTxYm` where ym is a
    // branded CycleKey. `<` does not enforce brands, so it type-checked.
    const earliestTxYm = allTx.length > 0 ? cycleKeyForISO(allTx[allTx.length - 1].date, startDay) : null;
    for (const k of periodKeys) {
      const b = byPeriod[k] ?? (byPeriod[k] = { needs: 0, wants: 0, savings: 0 });
      for (const ym of monthsInPeriod(k, trendPeriod)) {
        if (earliestTxYm && ym < earliestTxYm) continue;
        const r = recurringForMonth(recurring, ym, currentYm, toUSD, startDay);
        b.needs += r.needs; b.wants += r.wants; b.savings += r.savings;
      }
    }
    return periodKeys.map((k) => {
      const { needs, wants, savings } = byPeriod[k];
      const total = needs + wants + savings;
      return {
        key: k, label: periodLabel(k, trendPeriod, startDay), total,
        needsPct: total > 0 ? Math.round((needs / total) * 100) : 0,
        wantsPct: total > 0 ? Math.round((wants / total) * 100) : 0,
        savingsPct: total > 0 ? Math.round((savings / total) * 100) : 0,
      };
    });
  })();

  return (
    <main className="min-h-screen px-4 py-8 md:px-10" style={{ background: T.ink }}>
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>ESSA</p>
            <h1 className="text-3xl mt-1" style={SERIF}>{t("Transactions")}</h1>
          </div>
          <div className="flex gap-2 items-center flex-wrap">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("Search entries")}
              className="px-3 py-2 rounded-xl text-sm w-48 sm:w-64"
              style={{ background: T.panel, border: `1px solid ${T.line}`, color: T.text, outline: "none" }}
            />
            <select
              value={filter}
              aria-label={t("Month")} // A11Y-04 (owner-approved name, session 8)
              // Option values are cycle keys plus the literal "all" -- boundary cast.
                onChange={(e) => setFilter(e.target.value === "all" ? "all" : asCycleKey(e.target.value))}
              onFocus={() => setMonthPickerFocused(true)}
              onBlur={() => setMonthPickerFocused(false)}
              className="px-3 py-2 rounded-xl text-sm"
              // The outline is replaced by the same ring as Overview's picker and MoneyInput, not removed outright.
              style={{ background: T.panel, border: `1px solid ${monthPickerFocused ? T.jade : T.line}`, boxShadow: monthPickerFocused ? `0 0 0 3px ${T.jade}28` : "none", color: T.text, outline: "none" }}
            >
              <option value="all">{t("All time")}</option>
              {months.map((m) => <option key={m} value={m}>{fmtMo(m)}</option>)}
            </select>
            {/* Always visible, even with nothing deleted -- the point is to
                prove the recovery path exists, not just to surface it once
                there's something to recover. */}
            <button
              onClick={() => setShowDeleted((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium transition-all"
              style={{
                background: showDeleted ? T.brass + "22" : T.panel,
                border: `1px solid ${showDeleted ? T.brass : T.line}`,
                color: showDeleted ? T.brass : T.mute,
              }}
            >
              🗑 {t("Recently deleted")}
              {restorableCount > 0 && (
                <span
                  className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                  style={{ background: T.brass + "30", color: T.brass }}
                >
                  {restorableCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {showDeleted ? (<>
          <DeletedItems items={deletedItems} financials={financials} onChange={onChange} />
          {(deletedTx.length > 0 || deletedItems.length === 0) && <div className="rounded-2xl overflow-hidden" style={{ border: `1px solid ${T.line}` }}>
            {deletedTx.length === 0 ? (
              <div className="text-center py-20">
                <p className="text-sm" style={{ color: T.mute }}>{t("Nothing deleted.")}</p>
              </div>
            ) : (
              deletedTx.map((entry, i) => entry.purgedAt ? (
                // Nothing left to restore -- says so plainly rather than
                // showing an empty husk (a blank description, a $0 amount)
                // next to a Restore button that would restore nothing.
                <div
                  key={entry.id}
                  className="flex items-center gap-3 px-4 py-3"
                  style={{ background: T.panel, borderTop: i > 0 ? `1px solid ${T.line}` : undefined }}
                >
                  {/* TODO 162 (owner, 2026-12-07): a "Deleted" chip and muted text, not 50% opacity (under 4.5:1). */}
                  <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: T.mute }} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm flex items-center gap-1.5 min-w-0" style={{ color: T.mute }}>
                      <span className="italic">{t("Contents permanently removed")}</span>
                      <span className="flex-shrink-0 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full" style={{ background: T.coral + "22", color: T.coral }}>{t("Deleted")}</span>
                    </p>
                    <p className="text-[10px]" style={{ color: T.mute }}>
                      {t("{date} · deleted {deleted} · removed {removed}", { date: fmtDate(entry.date), deleted: fmtDate(entry.deletedAt), removed: fmtDate(entry.purgedAt) })}
                    </p>
                  </div>
                </div>
              ) : (
                <div
                  key={entry.id}
                  className="flex items-center gap-3 px-4 py-3"
                  style={{ background: T.panel, borderTop: i > 0 ? `1px solid ${T.line}` : undefined }}
                >
                  {/* TODO 162 (owner, 2026-12-07): a "Deleted" chip and muted text, not 75% opacity (under 4.5:1). */}
                  <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: BC[entry.bucket] }} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm flex items-center gap-1.5 min-w-0" style={{ color: T.mute }}>
                      <span className="truncate">{entry.description}</span>
                      <span className="flex-shrink-0 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full" style={{ background: T.coral + "22", color: T.coral }}>{t("Deleted")}</span>
                    </p>
                    <p className="text-[10px]" style={{ color: T.mute }}>
                      {t("{date} · {kind} · deleted {deleted}", { date: fmtDate(entry.date), kind: BL[entry.bucket], deleted: fmtDate(entry.deletedAt) })}
                    </p>
                  </div>
                  <div className="text-end flex-shrink-0">
                    <p className="text-sm font-medium tabular-nums" style={{ color: T.mute }}>{entry.amount === 0 ? entryFigure(entry) : money(entry.amount === null ? null : toUSDOn(entry.amount, entry.currency, entry.date), 2)}</p>
                  </div>
                  <button
                    onClick={() => restoreTransaction(entry.id)}
                    className="text-xs px-2.5 py-1.5 rounded-lg font-medium transition-all hover:opacity-90 flex-shrink-0"
                    style={{ background: T.jade, color: T.ink }}
                  >
                    {t("Restore")}
                  </button>
                  <button
                    onClick={() => { if (confirm(t("Permanently delete this transaction? Its details can't be recovered after this."))) purgeTransactionPermanently(entry.id); }}
                    aria-label={t("Delete permanently")}
                    className="text-xs px-2.5 py-1.5 rounded-lg font-medium transition-all hover:opacity-90 flex-shrink-0"
                    style={{ background: "transparent", border: `1px solid ${T.coral}60`, color: T.coral }}
                  >
                    {t("Delete permanently")}
                  </button>
                </div>
              ))
            )}
          </div>}
        </>) : (
        <>
        {/* Bucket summary */}
        <div className="grid grid-cols-3 gap-3">
          {bucketBreakdown.map(({ bucket: b, value }) => {
            const recurSum = b === "NEEDS" ? recurForFilter.needs : b === "WANTS" ? recurForFilter.wants : recurForFilter.savings;
            return (
              <div key={b} className="rounded-2xl px-4 py-4" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
                <p className="text-[10px] uppercase tracking-widest mb-2" style={{ color: T.mute }}>{BL[b]}</p>
                <p className="text-xl font-medium tabular-nums" style={{ ...SERIF, color: BC[b] }}>{money(value)}</p>
                {recurSum > 0 && <p className="text-[10px] mt-0.5" style={{ color: T.mute }}>{t("incl. {amount} recurring", { amount: money(recurSum) })}</p>}
              </div>
            );
          })}
        </div>

        {/* Where it went — visual breakdown for the current filter */}
        {(bucketTotal > 0 || categoryTotal > 0) && (
          <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
            <div className="flex gap-1.5 mb-4">
              {(["type", "category"] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => setDonutView(v)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium transition-all"
                  style={{
                    background: donutView === v ? T.brass + "22" : T.panelSoft,
                    border: `1px solid ${donutView === v ? T.brass : T.line}`,
                    color: donutView === v ? T.brass : T.mute,
                  }}
                >
                  {v === "type" ? t("By type") : t("By category")}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-6 flex-wrap">
              {donutView === "type" ? (
                <>
                  <Donut
                    segments={bucketBreakdown.map((b) => ({ value: b.value, color: BC[b.bucket], label: BL[b.bucket] }))}
                    trackColor={T.line}
                    labelColor={T.text} sublabelColor={T.mute}
                    centerLabel={money(bucketTotal)}
                    centerSublabel={filter === "all" ? t("all time") : fmtMo(filter)}
                  />
                  <div className="flex-1 min-w-[160px] space-y-2.5">
                    <p className="text-xs uppercase tracking-widest mb-1" style={{ color: T.mute }}>{t("Where it went")}{filter !== "all" ? ` · ${fmtMo(filter)}` : ""}</p>
                    {bucketBreakdown.map(({ bucket: b, value }) => (
                      <div key={b} className="flex items-center justify-between text-sm">
                        <span className="flex items-center gap-2" style={{ color: T.text }}>
                          <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: BC[b] }} />
                          {BL[b]}
                        </span>
                        <span style={{ ...NUMS, color: T.mute }}>
                          {money(value)} <span style={{ color: T.text }}>· {bucketTotal > 0 ? Math.round((value / bucketTotal) * 100) : 0}%</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <Donut
                    segments={categoryBreakdown.map((c, i) => ({ value: c.value, color: categoryColors[i % categoryColors.length], label: categoryLabel(c.key) }))}
                    trackColor={T.line}
                    labelColor={T.text} sublabelColor={T.mute}
                    centerLabel={money(categoryTotal)}
                    centerSublabel={filter === "all" ? t("all time") : fmtMo(filter)}
                  />
                  <div className="flex-1 min-w-[160px] space-y-2.5">
                    <p className="text-xs uppercase tracking-widest mb-1" style={{ color: T.mute }}>{t("Where it went")}{filter !== "all" ? ` · ${fmtMo(filter)}` : ""}</p>
                    {categoryBreakdown.map((c, i) => (
                      <div key={c.key} className="flex items-center justify-between text-sm">
                        <span className="flex items-center gap-2" style={{ color: T.text }}>
                          <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: categoryColors[i % categoryColors.length] }} />
                          {categoryIcon(c.key)} {categoryLabel(c.key)}
                        </span>
                        <span style={{ ...NUMS, color: T.mute }}>
                          {money(c.value)} <span style={{ color: T.text }}>· {categoryTotal > 0 ? Math.round((c.value / categoryTotal) * 100) : 0}%</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
            {/* TODO 152, PR B3a (M1): the entries in this filter left out of these figures. */}
            <NotCountedLine names={leftOutHere} className="text-xs mt-3" />
          </div>
        )}
        {/* With nothing counted there's no breakdown, and the line stands alone. */}
        {!(bucketTotal > 0 || categoryTotal > 0) && <NotCountedLine names={leftOutHere} className="text-xs" />}

        {/* Category trends */}
        {allTx.length > 0 && (
          <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
            <div className="flex items-center flex-wrap justify-between gap-3 mb-4">
              <p className="text-xs uppercase tracking-widest" style={{ color: T.mute }}>{t("Category trends")}</p>
              <div className="flex gap-1.5 flex-wrap">
                {(["monthly", "quarterly", "yearly"] as const).map((p) => (
                  <button
                    key={p}
                    onClick={() => setTrendPeriod(p)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-medium capitalize transition-all"
                    style={{
                      background: trendPeriod === p ? T.brass + "22" : T.panelSoft,
                      border: `1px solid ${trendPeriod === p ? T.brass : T.line}`,
                      color: trendPeriod === p ? T.brass : T.mute,
                    }}
                  >
                    {FREQ_LABELS[p]}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-3">
              {trendData.map((p) => (
                <div key={p.key}>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span style={{ color: T.text }}>{p.label}</span>
                    <span style={{ ...NUMS, color: T.mute }}>
                      <span style={{ color: T.sky }}>{p.needsPct}%</span> · <span style={{ color: T.brass }}>{p.wantsPct}%</span> · <span style={{ color: T.jade }}>{p.savingsPct}%</span>
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full overflow-hidden flex" style={{ background: T.line }}>
                    {p.needsPct > 0 && <div style={{ width: `${p.needsPct}%`, background: T.sky }} />}
                    {p.wantsPct > 0 && <div style={{ width: `${p.wantsPct}%`, background: T.brass }} />}
                    {p.savingsPct > 0 && <div style={{ width: `${p.savingsPct}%`, background: T.jade }} />}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex gap-4 text-[11px] mt-4" style={{ color: T.mute }}>
              <span><span style={{ color: T.sky }}>■</span> {t("Needs")}</span>
              <span><span style={{ color: T.brass }}>■</span> {t("Wants")}</span>
              <span><span style={{ color: T.jade }}>■</span> {t("Savings")}</span>
            </div>
          </div>
        )}

        {/* List by month */}
        {(Object.keys(grouped) as CycleKey[]).sort().reverse().map((mo) => {
          const txs = grouped[mo];
          const recurRows = recurringRowsForMonth(mo);
          // Spend total for the header -- INCOME rows are shown in the list
          // below but excluded here, same as everywhere else on this page
          // that means "spend" (bucket-summary cards, the donut, trends).
          // TRANSFER (2.4.55) excluded too -- not spend, and its amount can
          // be negative (an incoming leg).
          // Session 19: the shared spending rule (lib/spending.ts): a change-back nets against Wants; income, transfers and other reimbursements stay out.
          const moTotal = totalSpent(txs, (t) => toUSDOn(t.amount, t.currency, t.date)) + recurRows.reduce((s, rr) => s + rr.usd, 0);
          return (
            <div key={mo}>
              <div className="flex justify-between items-baseline mb-2 px-1">
                <p className="text-xs uppercase tracking-widest" style={{ color: T.mute }}>{fmtMo(mo)}</p>
                <p className="text-xs tabular-nums" style={{ color: T.mute }}>{money(moTotal)}</p>
              </div>
              <div className="rounded-2xl overflow-hidden" style={{ border: `1px solid ${T.line}` }}>
                {txs.map((entry, i) => (
                  <div
                    key={entry.id}
                    className="flex items-center gap-3 px-4 py-3 group"
                    style={{ background: T.panel, borderTop: i > 0 ? `1px solid ${T.line}` : undefined }}
                  >
                    <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: BC[entry.bucket] }} />
                    <div className="flex-1 min-w-0">
                      {(() => {
                        const divergence = cycleMonthDivergence(entry, recurring, startDay);
                        // Display-only sibling lookup -- linkedPaymentId
                        // (Batch C) exists purely to group two currency legs
                        // of one real payment in the UI; this never feeds a
                        // total, only which caption renders on this row.
                        const splitSibling = entry.linkedPaymentId
                          ? allTx.find((o) => o.id !== entry.id && o.linkedPaymentId === entry.linkedPaymentId)
                          : undefined;
                        return (
                          <>
                            <p className="text-sm truncate" style={{ color: T.text }}>
                              {entry.description}
                              {divergence && <span title={divergence} style={{ color: T.brass }}> ⚠</span>}
                            </p>
                            {/* Was hover-only (title= alone) -- unreachable on touch. */}
                            {divergence && (
                              <p className="text-[10px]" style={{ color: T.brass }}>{divergence}</p>
                            )}
                            {/* Sessions 15-17 (owner): an ordinary transfer's rows say "⇄ transfer · also" the other
                                row's amount, unsigned on both rows (lira in lira); a real split payment keeps its caption. */}
                            {splitSibling && entry.bucket === "TRANSFER" && splitSibling.bucket === "TRANSFER" ? (
                              <p className="text-[10px]" style={{ color: T.jade }}>
                                {t("⇄ transfer · also {amount}", { amount: fmtCur(splitSibling.amount === null ? null : Math.abs(splitSibling.amount), splitSibling.currency) })}
                              </p>
                            ) : splitSibling && (
                              <p className="text-[10px]" style={{ color: T.jade }}>
                                {t("⇄ split payment · also {amount}", { amount: fmtCur(splitSibling.amount, splitSibling.currency) })}
                              </p>
                            )}
                            {/* Foreign cash, model 2: an exchange row (approved caption, session 15) and a
                                change-back row (approved, session 19) say what they are. */}
                            {entry.fx?.kind === "exchange" && (
                              <p className="text-[10px]" style={{ color: T.jade }}>{t("⇄ exchange · {amount} received", { amount: fmtForeign(entry.fx.amount, entry.fx.code) })}</p>
                            )}
                            {entry.fx?.kind === "back" && (
                              <p className="text-[10px]" style={{ color: T.jade }}>{t("⇄ changed back · {amount}", { amount: fmtForeign(entry.fx.amount, entry.fx.code) })}</p>
                            )}
                          </>
                        );
                      })()}
                      <p className="text-[10px]" style={{ color: T.mute }}>
                        {fmtDate(entry.date)} · {BL[entry.bucket]}
                        {entry.category && ` · ${categoryIcon(entry.category)} ${categoryLabel(entry.category)}`}
                        {entry.cardLabel
                          ? <> · <span className="whitespace-nowrap">{entry.cardLabel}</span></>
                          : entry.paymentMethod === "cash"
                          ? ` · ${t("Cash")}`
                          : entry.paymentMethod === "other"
                          ? entry.paymentNote ? ` · 🤝 ${entry.paymentNote}` : ` · ${t("Other")}`
                          : ""}
                      </p>
                    </div>
                    <button
                      onClick={() => onEdit(entry.id)}
                      aria-label={t("Edit transaction")}
                      className="flex-shrink-0 text-[10px] px-1.5 py-0.5 rounded transition-all glyph-hover"
                      style={{ color: T.mute, border: `1px solid ${T.brass}40` }}
                    >✎</button>
                    <div className="text-end flex-shrink-0">
                      {/* T8 (session 33): the entry's own currency first, as My Finances shows it; a lira entry's dollars beneath. */}
                      {/* TODO 152, PR B (M6): a missing amount says so, in place of the figure. */}
                      {entry.amount === null ? <MissingRowLine text={missingEdit()} /> : (<>
                      <p className="text-sm font-medium tabular-nums" style={{ color: BC[entry.bucket] }}>{entryFigure(entry)}</p>
                      {/* 9-N phase 4b: and any other currency's, at its own day's rate. */}
                      {(entry.currency ?? "USD") !== "USD" && entry.amount !== 0 && (
                        <p className="text-[10px]" style={{ color: T.mute }}>{money(toUSDOn(entry.amount, entry.currency, entry.date), 2)}</p>
                      )}
                      </>)}
                    </div>
                  </div>
                ))}
                {recurRows.map(({ r, usd }, i) => (
                  <div
                    key={`recur-${r.id}`}
                    className="flex items-center gap-3 px-4 py-3"
                    style={{ background: T.panelSoft, borderTop: (txs.length > 0 || i > 0) ? `1px solid ${T.line}` : undefined }}
                  >
                    <span className="text-xs flex-shrink-0" style={{ color: T.mute }}>↻</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm truncate" style={{ color: T.text }}>{r.emoji ? `${r.emoji} ` : ""}{r.name}</p>
                      <p className="text-[10px]" style={{ color: T.mute }}>
                        {t("Recurring")} · {BL[r.bucket]}{r.category && ` · ${categoryIcon(r.category)} ${categoryLabel(r.category)}`} · {FREQ_LABELS[r.frequency]}
                      </p>
                    </div>
                    <div className="text-end flex-shrink-0">
                      <p className="text-sm font-medium tabular-nums" style={{ color: BC[r.bucket] }}>{money(usd, 2)}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="text-center py-20">
            <p className="text-sm" style={{ color: T.mute }}>
              {allTx.length === 0 ? t("No transactions yet. Add them in My Finances.") : t("No transactions match your search.")}
            </p>
          </div>
        )}
        </>
        )}
      </div>
    </main>
  );
}
