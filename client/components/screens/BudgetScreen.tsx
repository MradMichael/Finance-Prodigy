"use client";

import { useEffect } from "react";
import type { LocalFinancials, BudgetRuleKey } from "../../lib/localData";
import { BUDGET_RULES, MIN_SPLIT_PCT, floorCustomSplit, moneyEquals, paydayOf, fmtDate, settingsEdited } from "../../lib/localData";
import { periodNoun, paydayToday } from "../../lib/period";
import type { computeDashboard } from "../../lib/computeDashboard";
import { bucketDisplayState } from "../../lib/computeDashboard";
import { useTheme } from "../../contexts/ThemeContext";
import { SERIF, money } from "./shared";
import { NotCountedLine } from "../MissingLines";
import { withPastPeriods } from "../../lib/savingsTargetNote";
import { percent } from "../../lib/figures";
import { thisPeriod } from "../../lib/phrases";
import { t } from "../../lib/words";
import { tx } from "../words";

export default function BudgetScreen({
  financials,
  dashData,
  onChange,
  isLatest,
}: {
  financials: LocalFinancials;
  dashData: ReturnType<typeof computeDashboard>;
  onChange: (f: LocalFinancials) => void;
  /** AUDIT 2.4.174: whether `copy` is still the page's latest (false once a newer copy has been handed over). */
  isLatest?: (copy: LocalFinancials) => boolean;
}) {
  const T = useTheme();
  const noun = periodNoun(paydayToday(paydayOf(financials))); // TODO 171, PR 2: the day in force now
  const { month } = dashData;
  const income = month.income;

  const ruleKey: BudgetRuleKey = financials.budgetRule ?? "50-30-20";
  const customNeeds = financials.budgetCustomNeeds ?? 50;
  const customWants = financials.budgetCustomWants ?? 30;

  // One-time heal for a split saved before MIN_SPLIT_PCT existed (e.g.
  // Needs at 0%) -- corrects it on load instead of leaving broken data in
  // place until the user happens to touch a slider themselves.
  //
  // AUDIT 2.4.174 (session 65): skipped when a newer copy was handed over
  // after this render (the monthly snapshot's guard, 2.4.170): an edit that
  // landed between Budget's first render and this effect would otherwise be
  // replaced by this render's copy. That happens when the render was
  // scheduled rather than the answer to a tap (its code arriving on a first
  // visit, a sync merge). Keyed on the whole copy, so the newer copy's own
  // render runs it again, on top of it. Without isLatest (the screen rendered
  // alone), no newer copy can exist.
  useEffect(() => {
    if (ruleKey !== "custom") return;
    if (isLatest && !isLatest(financials)) return;
    const healed = floorCustomSplit(customNeeds, customWants);
    if (healed.needs !== customNeeds || healed.wants !== customWants) {
      // 2.4.106: stamp WHAT changed, not just that something did. The
      // adjustment itself is necessary -- 85/15 leaves Savings at 0% and
      // breaks every downstream ratio -- so the defect was never the write,
      // it was that a restored backup quietly became a different budget.
      onChange({
        ...financials,
        budgetCustomNeeds: healed.needs, budgetCustomWants: healed.wants,
        budgetSplitHealedAt: new Date().toISOString(),
        budgetSplitHealedFrom: { needs: customNeeds, wants: customWants },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [financials]);

  /** Drops the stamp -- on dismissal, or once the user edits the split themselves. */
  function clearHealNotice(patch: Partial<LocalFinancials> = {}) {
    const next = { ...financials, ...patch };
    delete next.budgetSplitHealedAt;
    delete next.budgetSplitHealedFrom;
    onChange(next);
  }
  const healedFrom = financials.budgetSplitHealedAt ? financials.budgetSplitHealedFrom : undefined;

  const targetPct = ruleKey === "custom"
    ? floorCustomSplit(customNeeds, customWants)
    : { needs: BUDGET_RULES[ruleKey].needs, wants: BUDGET_RULES[ruleKey].wants, savings: BUDGET_RULES[ruleKey].savings };

  // 2.4.70: the DISPLAYED target is income * pct for this month, with no
  // rollover applied, so it reconciles against the percentage label shown
  // beside it and the three sum to income. It previously used
  // effectiveBudgetTargets (rollover-adjusted), which meant dividing the
  // shown dollar figure by the shown percentage returned a number that was
  // not the user's income -- and a different wrong number under each budget
  // rule, since the rollover term gets scaled by 1/pct.
  //
  // dashData.budgetTargets, still not a local recompute: it is computed from
  // the same effective income (including one-off INCOME transactions) that
  // every other screen uses, which is why recomputing income * pct/100 here
  // would NOT be equivalent.
  //
  // Rollover is not removed. budgetPace and its alerts deliberately keep
  // judging spend against the rollover-adjusted target
  // (effectiveBudgetTargets / bucketTargetAmt), so a bucket carrying a
  // deficit still warns earlier than this row's headroom alone implies.
  const targetAmt = dashData.budgetTargets;

  const actual = { needs: month.needsSpend, wants: month.wantsSpend, savings: month.savingsContrib };

  // Smart suggestion: find the tightest rule where needs% >= actual needs%
  const actualNeedsPct = income > 0 ? (actual.needs / income) * 100 : 0;
  function suggestRule(): BudgetRuleKey {
    const ordered: BudgetRuleKey[] = ["40-30-30", "50-30-20", "60-20-20", "70-20-10", "80-15-5"];
    for (const k of ordered) {
      if (BUDGET_RULES[k].needs >= actualNeedsPct) return k;
    }
    return "custom";
  }
  const suggested = suggestRule();
  // 2.4.128 -- `suggested === "custom"` means suggestRule found NO preset
  // that fits: needs are over 80% of income and 80-15-5 is the loosest split
  // there is. The banner used to fire anyway and offer "Switch to Custom",
  // whose percentages come from budgetCustomNeeds/Wants (default 50/30) and
  // NOT from BUDGET_RULES.custom -- so it proposed a 50% needs allowance to
  // someone already overrunning an 80% one, described as "a more realistic
  // fit". Exactly backwards.
  //
  // Suppressed rather than reworded: when nothing tighter exists there is
  // nothing honest to offer, and saying nothing beats saying something
  // false. Seeding a custom suggestion from actualNeedsPct would give the
  // banner something true to say here -- deliberately NOT done, it is a
  // separate decision (see 2.4.128's follow-up).
  const showSuggestion = income > 0 && suggested !== "custom"
    && suggested !== ruleKey && ruleKey !== "custom"
    && actualNeedsPct > BUDGET_RULES[ruleKey].needs;

  function applyRule(k: BudgetRuleKey) {
    onChange({ ...financials, budgetRule: k, ...settingsEdited(financials, ["budget"]) });
  }

  const buckets = [
    { key: "needs"   as const, bucket: "NEEDS"   as const, label: t("Needs"),   color: T.sky,   actual: actual.needs,   target: targetAmt.needs,   pct: targetPct.needs   },
    { key: "wants"   as const, bucket: "WANTS"   as const, label: t("Wants"),   color: T.brass, actual: actual.wants,   target: targetAmt.wants,   pct: targetPct.wants   },
    { key: "savings" as const, bucket: "SAVINGS" as const, label: t("Savings"), color: T.jade,  actual: actual.savings, target: targetAmt.savings, pct: targetPct.savings },
  ];

  return (
    <main className="min-h-screen px-4 py-8 md:px-10" style={{ background: T.ink }}>
      <div className="max-w-3xl mx-auto space-y-6">

        {/* Header */}
        <div>
          <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>ESSA</p>
          <h1 className="text-3xl mt-1" style={SERIF}>{t("Budget")}</h1>
          <p className="text-sm mt-1" style={{ color: T.mute }}>
            {t("Pick the split that fits your income. You can always adjust it.")}
          </p>
        </div>

        {/* Smart suggestion banner */}
        {showSuggestion && (
          <div className="rounded-2xl p-4 space-y-2" style={{ background: T.brass + "14", border: `1px solid ${T.brass}40` }}>
            <p className="text-sm font-semibold" style={{ color: T.brass }}>{t("A better fit might be available")}</p>
            <p className="text-xs leading-relaxed" style={{ color: T.mute }}>
              {tx("Your needs are taking {taken} of income {period}, more than the {allowed} your current split allows. The {model} model ({description}) would be a more realistic fit.", {
                taken: <strong style={{ color: T.text }}>{percent(Math.round(actualNeedsPct))}</strong>,
                period: thisPeriod(noun),
                allowed: <strong style={{ color: T.text }}>{percent(BUDGET_RULES[ruleKey].needs)}</strong>,
                model: <strong style={{ color: T.text }}>{BUDGET_RULES[suggested].label}</strong>,
                description: BUDGET_RULES[suggested].desc.toLowerCase(),
              })}
            </p>
            <button
              onClick={() => applyRule(suggested)}
              className="px-4 py-1.5 rounded-xl text-xs font-semibold transition-all hover:opacity-90"
              style={{ background: T.brass, color: T.ink }}
            >
              {t("Switch to {model}", { model: BUDGET_RULES[suggested].label })}
            </button>
          </div>
        )}

        {/* Rule picker grid */}
        <div className="rounded-2xl p-5 space-y-4" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <h2 className="text-xs uppercase tracking-widest" style={{ color: T.mute }}>{t("Budget model")}</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {(Object.entries(BUDGET_RULES) as [BudgetRuleKey, typeof BUDGET_RULES[BudgetRuleKey]][])
              .filter(([k]) => k !== "custom")
              .map(([k, r]) => {
                const active = ruleKey === k;
                return (
                  <button
                    key={k}
                    onClick={() => applyRule(k)}
                    className="rounded-xl p-3.5 text-start transition-all"
                    style={{
                      background: active ? T.jade + "1A" : T.panelSoft,
                      border: `1px solid ${active ? T.jade : T.line}`,
                    }}
                  >
                    <p className="text-sm font-bold" style={{ color: active ? T.jade : T.text }}>{r.label}</p>
                    <p className="text-[10px] mt-0.5 leading-snug" style={{ color: T.mute }}>{r.desc}</p>
                    <div className="flex gap-1.5 mt-2.5 text-[9px] font-medium">
                      <span style={{ color: T.sky }}>{t("N·{percent}", { percent: percent(r.needs) })}</span>
                      <span style={{ color: T.line }}>·</span>
                      <span style={{ color: T.brass }}>{t("W·{percent}", { percent: percent(r.wants) })}</span>
                      <span style={{ color: T.line }}>·</span>
                      <span style={{ color: T.jade }}>{t("S·{percent}", { percent: percent(r.savings) })}</span>
                    </div>
                    {active && <span className="text-[9px] mt-1.5 block" style={{ color: T.jade }}>{t("✓ active")}</span>}
                  </button>
                );
              })}

            {/* Custom tile */}
            <button
              onClick={() => applyRule("custom")}
              className="rounded-xl p-3.5 text-start transition-all"
              style={{
                background: ruleKey === "custom" ? T.jade + "1A" : T.panelSoft,
                border: `1px solid ${ruleKey === "custom" ? T.jade : T.line}`,
              }}
            >
              <p className="text-sm font-bold" style={{ color: ruleKey === "custom" ? T.jade : T.text }}>{t("Custom")}</p>
              <p className="text-[10px] mt-0.5 leading-snug" style={{ color: T.mute }}>{t("Set your own percentages")}</p>
              {ruleKey === "custom" && <span className="text-[9px] mt-1.5 block" style={{ color: T.jade }}>{t("✓ active")}</span>}
            </button>
          </div>

          {/* Custom sliders */}
          {ruleKey === "custom" && (
            <div className="rounded-xl p-4 space-y-3" style={{ background: T.ink, border: `1px solid ${T.line}` }}>
              <p className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.jade }}>{t("Custom percentages")}</p>
              {healedFrom && financials.budgetSplitHealedAt && (
                <div className="rounded-lg px-3 py-2.5 flex items-start gap-2" style={{ background: T.brass + "12", border: `1px solid ${T.brass}30` }}>
                  {/* 2.4.130 -- a STANDING STATE, not an event.
                      "it was adjusted" reads as "just now". The notice is
                      shown whenever custom is selected and the stamp is
                      still set, which after a preset round-trip can be
                      weeks later -- accurate, but sounding like news
                      (2.4.127 finding B, second half; the falsifying path
                      itself went with 2.4.129).
                      Three changes: present tense for the current split,
                      the DATE the adjustment actually happened (read from
                      budgetSplitHealedAt, which was stored from the start
                      and never rendered), and "Got it" for a control that
                      records an acknowledgement rather than closing a
                      transient. */}
                  <div className="flex-1">
                    <p className="text-xs" style={{ color: T.text }}>
                      {tx("Your split is held at {split}.", { split: <strong>{targetPct.needs} / {targetPct.wants} / {targetPct.savings}</strong> })}
                    </p>
                    <p className="text-[10px] mt-1" style={{ color: T.mute }}>
                      {tx("Saved as {split} on {date}, which left Savings below {percent} — every target that divides by Savings breaks at zero, so it is floored. Change the sliders below if that is not what you want.", {
                        split: <strong style={{ color: T.text }}>{healedFrom.needs} / {healedFrom.wants}</strong>,
                        date: <strong style={{ color: T.text }}>{fmtDate(financials.budgetSplitHealedAt)}</strong>,
                        percent: percent(MIN_SPLIT_PCT),
                      })}
                    </p>
                  </div>
                  <button
                    type="button" aria-label={t("Dismiss")}
                    className="text-[10px] font-semibold px-2 py-1 rounded-lg flex-shrink-0 transition-all"
                    style={{ color: T.brass, border: `1px solid ${T.brass}40` }}
                    onClick={() => clearHealNotice()}
                  >{t("Got it")}</button>
                </div>
              )}
              {([t("Needs"), t("Wants")] as const).map((label) => {
                const name   = label === "Needs" ? t("Needs") : t("Wants");
                const val    = label === "Needs" ? customNeeds : customWants;
                const other  = label === "Needs" ? customWants : customNeeds;
                // Reserves MIN_SPLIT_PCT for Savings too, not just this
                // slider's own floor -- otherwise Needs+Wants can sum to
                // 100 here (Savings visually at 0%) while floorCustomSplit
                // (what computeDashboard.ts actually uses) squeezes Wants
                // back down to leave Savings its own 5% floor, so the
                // slider would show a different Wants% than the rest of the
                // app is actually budgeting against.
                const maxVal = Math.max(MIN_SPLIT_PCT, 100 - MIN_SPLIT_PCT - other);
                return (
                  <div key={label}>
                    <div className="flex justify-between text-xs mb-1.5">
                      <span style={{ color: T.mute }}>{name}</span>
                      <span style={{ color: T.jade }}>{percent(val)}</span>
                    </div>
                    <input
                      type="range" min={MIN_SPLIT_PCT} max={maxVal} step={5}
                      value={Math.min(Math.max(val, MIN_SPLIT_PCT), maxVal)}
                      onChange={(e) => {
                        // Persist the floored PAIR, not just this field --
                        // otherwise the other slider's stored value can go
                        // stale (its handle clamps for display via maxVal,
                        // but its {val}% label keeps showing the old,
                        // now-out-of-range number until it's dragged too).
                        const raw = parseInt(e.target.value);
                        const floored = label === "Needs"
                          ? floorCustomSplit(raw, customWants)
                          : floorCustomSplit(customNeeds, raw);
                        // Clears the heal stamp too: once the user moves a
                        // slider the split is theirs, and a notice about
                        // what it used to be is no longer news.
                        clearHealNotice({ budgetCustomNeeds: floored.needs, budgetCustomWants: floored.wants, ...settingsEdited(financials, ["budget"]) });
                      }}
                      className="w-full" style={{ accentColor: T.jade }}
                      aria-label={t("Custom {bucket} percentage", { bucket: name })}
                    />
                    {val < 10 && (
                      <p className="text-[10px] mt-1" style={{ color: T.brass }}>
                        {t("{Bucket} this low means almost none of your spending counts as {bucket}. Intentional?", { Bucket: name, bucket: name.toLowerCase() })}
                      </p>
                    )}
                  </div>
                );
              })}
              <div className="flex justify-between text-xs pt-1" style={{ borderTop: `1px solid ${T.line}` }}>
                <span style={{ color: T.mute }}>{t("Savings (auto)")}</span>
                <span style={{ color: T.jade }}>
                  {percent(targetPct.savings)}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* This month vs target */}
        {moneyEquals(income, 0) ? (
          <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
            <p className="text-sm" style={{ color: T.mute }}>
              {tx("Set your monthly income in {setup} to see how your spending compares to this budget.", { setup: <strong style={{ color: T.text }}>{t("Setup")}</strong> })}
            </p>
          </div>
        ) : (
          <div className="rounded-2xl p-5 space-y-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
            <h2 className="text-xs uppercase tracking-widest" style={{ color: T.mute }}>{t("{Period} vs target", { Period: noun === "month" ? t("This month") : t("This cycle") })}</h2>

            {buckets.map(({ key, bucket, label, color, actual: act, target: tgt, pct }) => {
              const barPct = tgt > 0 ? (act / tgt) * 100 : 0;
              // budgetPace's own carve-outs (computeDashboard.ts), applied
              // here too: a target rolled to $0 by rollover isn't a real
              // ceiling, and Savings is a floor, not a ceiling -- it never
              // reads "over".
              const state = bucketDisplayState(bucket, tgt, act);
              const alarmed = state.kind === "over";
              const withPast = withPastPeriods(bucket, tgt, dashData.budgetRollover[key], act, noun);
              return (
                <div key={key}>
                  <div className="flex justify-between items-baseline mb-1.5">
                    <span className="text-sm" style={{ color: T.text }}>
                      {label}
                      <span className="ms-1.5 text-[10px]" style={{ color: T.mute }}>{t("target {percent} · {amount}", { percent: percent(pct), amount: money(tgt) })}</span>
                    </span>
                    <span className="text-sm tabular-nums font-medium" style={{ color: alarmed ? T.coral : color }}>
                      {money(act)}
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full overflow-hidden" style={{ background: T.line }}>
                    <div
                      className="h-full rounded-full transition-all duration-700"
                      style={{ width: `${Math.min(100, barPct)}%`, background: alarmed ? T.coral : color }}
                    />
                  </div>
                  <p className="text-[10px] mt-1" style={{ color: alarmed ? T.coral : T.mute }}>
                    {state.kind === "zeroed"
                      ? (noun === "month"
                        ? t("Target rolled to {zero} this month — no headroom carried in from prior months.", { zero: money(0) })
                        : t("Target rolled to {zero} this cycle — no headroom carried in from prior cycles.", { zero: money(0) }))
                      : state.kind === "met"
                      ? t("Savings target met for {period}.", { period: thisPeriod(noun) })
                      : state.kind === "over"
                      ? t("{amount} over. Consider trimming {bucket} or switching to a looser model", { amount: money(state.over), bucket: label.toLowerCase() })
                      : bucket === "SAVINGS"
                      ? t("{amount} to go to hit {period}'s savings target", { amount: money(state.headroom), period: thisPeriod(noun) })
                      : t("{amount} of headroom left", { amount: money(state.headroom) })}
                  </p>
                  {withPast && <p data-testid={`${key}-with-past`} className="text-[10px] mt-0.5" style={{ color: T.mute }}>{withPast}</p>}
                </div>
              );
            })}

            {/* Net summary row */}
            <div className="grid grid-cols-2 gap-3 pt-4" style={{ borderTop: `1px solid ${T.line}` }}>
              <div className="rounded-xl px-4 py-3" style={{ background: T.panelSoft }}>
                <p className="text-[10px] uppercase tracking-widest mb-1" style={{ color: T.mute }}>{t("Savings rate")}</p>
                <p className="text-lg font-semibold tabular-nums" style={{ color: T.jade }}>
                  {percent(month.savingsRatePct, 1)}
                  <span className="text-xs font-normal ms-1" style={{ color: T.mute }}>{t("of income")}</span>
                </p>
              </div>
              <div className="rounded-xl px-4 py-3" style={{ background: T.panelSoft }}>
                <p className="text-[10px] uppercase tracking-widest mb-1" style={{ color: T.mute }}>{t("Net cash flow")}</p>
                <p className="text-lg font-semibold tabular-nums" style={{ color: month.netCashFlow >= 0 ? T.jade : T.coral }}>
                  {month.netCashFlow >= 0 ? "+" : ""}{money(month.netCashFlow)}
                </p>
              </div>
            </div>
            {/* TODO 152, PR B3a (M1): this cycle's entries left out of these figures. */}
            <NotCountedLine names={dashData.notCounted.month} className="text-xs" />
          </div>
        )}

        {/* Low-income note */}
        {income > 0 && actualNeedsPct > 65 && (
          <div className="rounded-2xl p-4" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
            <p className="text-xs font-semibold mb-1" style={{ color: T.text }}>{t("A note on tight budgets")}</p>
            <p className="text-xs leading-relaxed" style={{ color: T.mute }}>
              {tx("When most of your income goes to essentials, classical budget rules stop being useful benchmarks. The goal isn't to hit an arbitrary split. It's to keep essentials covered, avoid debt, and save whatever margin exists. The {survival} model or {custom} mode let you set targets that actually reflect your reality.", {
                survival: <strong style={{ color: T.text }}>{t("Survival (80/15/5)")}</strong>,
                custom: <strong style={{ color: T.text }}>{t("Custom")}</strong>,
              })}
            </p>
          </div>
        )}

      </div>
    </main>
  );
}
