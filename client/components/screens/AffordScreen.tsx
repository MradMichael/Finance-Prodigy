"use client";

// Can I afford it? (owner, 21 Dec 2026: "Build everything till the end"; plan docs/plans/can-i-afford-it.md).
// Type a price, one payment or every month, and see what it does to your month. Reads your data, saves nothing.
// Every sentence here is a draft for the owner's word.
import { useState } from "react";
import type { LocalFinancials, Currency } from "../../lib/localData";
import { lbpRateOf, makeToUSDLive, moneyMaxFor, paydayOf } from "../../lib/localData";
import type { DashboardPayload } from "../../lib/computeDashboard";
import { monthSummary } from "../../lib/computeDashboard";
import { currentCycleKey, cycleBounds } from "../../lib/period";
import { checkAffordability, usualMonthLeft, billsDueBefore, type AffordKind, type AffordResult } from "../../lib/affordability";
import { parseAmount } from "../../lib/amount";
import { billsBeforePayday } from "../../lib/billsBeforePayday";
import { calendarDayOf } from "../../lib/calendarDay";
import { useTheme } from "../../contexts/ThemeContext";
import { SERIF, money } from "./shared";
import { Label, MoneyInput, CurrencyToggle } from "../form/Primitives";

const KINDS: { value: AffordKind; label: string }[] = [
  { value: "once", label: "One payment" },
  { value: "monthly", label: "Every month" },
];

const localISO = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The one sentence at the top of the answer. */
export function affordHeadline(r: AffordResult, kind: AffordKind): string {
  switch (r.verdict) {
    case "fits": return kind === "monthly" ? `Yes. After your usual month you'd still have ${money(r.leftAfter)} left.` : "Yes. It fits in what's left this cycle.";
    case "save_first": return "Not from this cycle. You'd need to save for it first.";
    case "no_plan": return "Not from this cycle, and nothing goes to savings each month yet.";
    case "save_less": return `Only if you save less: ${money(r.savingsAfter! + r.shortBy)} a month would become ${money(r.savingsAfter!)}.`;
    case "doesnt_fit": return `It doesn't fit: you'd be ${money(r.shortAfterSavings!)} short each month, even after saving nothing.`;
    default: return "";
  }
}

export default function AffordScreen({ financials, dashData }: { financials: LocalFinancials; dashData: DashboardPayload }) {
  const T = useTheme();
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState<Currency>("USD");
  const [kind, setKind] = useState<AffordKind>("once");

  const lbpRate = lbpRateOf(financials);
  const toUSD = makeToUSDLive(financials);
  const parsed = parseAmount(price);
  const priceUSD = parsed === null ? NaN : toUSD(parsed, currency);

  const left = monthSummary(dashData.month).left;
  const payday = paydayOf(financials);
  const { end } = cycleBounds(currentCycleKey(dashData.anchor, payday), payday);
  // Every bill before payday, not Renewing soon's 7 days (docs/plans/bills-before-payday.md).
  const billsStillDue = billsDueBefore(billsBeforePayday(financials, calendarDayOf(dashData.anchor), localISO(end)), localISO(end), toUSD);
  const usual = usualMonthLeft(dashData.sixMonthTrend, left);
  const goalsActive = dashData.goals.filter((g) => !g.paused && !g.achieved && !g.missing).length;

  const r = checkAffordability({
    priceUSD, kind, income: financials.income ?? 0,
    leftThisCycle: left, billsStillDue,
    monthlySavings: Math.max(0, dashData.budgetTargets.savings),
    usualMonthLeft: usual.left, usualFromThisCycle: usual.fromThisCycle,
    safetyNet: { balance: dashData.emergencyFund.balance, targetAmount: dashData.emergencyFund.targetAmount, targetMonths: dashData.emergencyFund.targetMonths },
    goalsActive,
  });

  const good = r.verdict === "fits";
  const tone = good ? T.jade : (r.verdict === "save_first" || r.verdict === "save_less") ? T.brass : T.coral;
  const row = (label: string, value: string) => (
    <div className="flex items-baseline justify-between gap-3 py-1.5" style={{ borderTop: `1px solid ${T.line}` }}>
      <span className="text-sm" style={{ color: T.mute }}>{label}</span>
      <span className="text-sm tabular-nums" style={{ color: T.text }}>{value}</span>
    </div>
  );

  return (
    <main className="min-h-screen px-4 py-8 md:px-10" style={{ background: T.ink }}>
      <div className="max-w-3xl mx-auto space-y-6">

        <div>
          <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>ESSA</p>
          <h1 className="text-3xl mt-1" style={SERIF}>Can I afford it?</h1>
          <p className="text-sm mt-2" style={{ color: T.mute }}>Check a price against your month before you spend.</p>
        </div>

        <div className="rounded-2xl p-5 space-y-3" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="afford-price">Price</Label>
              <MoneyInput id="afford-price" value={price} onChange={setPrice} placeholder="0" max={moneyMaxFor(currency, lbpRate)} />
            </div>
            <div>
              <Label>Currency</Label>
              <CurrencyToggle value={currency} onChange={setCurrency} />
            </div>
          </div>
          <div>
            <Label>How you pay</Label>
            <div className="grid grid-cols-2 gap-2">
              {KINDS.map((k) => (
                <button
                  key={k.value}
                  onClick={() => setKind(k.value)}
                  aria-pressed={kind === k.value}
                  className="py-2 rounded-xl text-xs font-medium transition-all"
                  style={{
                    background: kind === k.value ? T.jade + "22" : T.panelSoft,
                    border: `1px solid ${kind === k.value ? T.jade : T.line}`,
                    color: kind === k.value ? T.jade : T.mute,
                  }}
                >{k.label}</button>
              ))}
            </div>
          </div>
        </div>

        {r.verdict === "no_income" && (
          <p className="text-sm" style={{ color: T.mute }}>Set your monthly income in Setup to check a price here.</p>
        )}

        {r.verdict !== "no_income" && r.verdict !== "no_price" && (
          <section aria-label="Answer" className="rounded-2xl p-5 space-y-3" style={{ background: T.panel, border: `1px solid ${tone}` }}>
            <p className="text-lg" style={{ ...SERIF, color: tone }}>{affordHeadline(r, kind)}</p>

            {kind === "once" && (
              <div>
                {row("Free this cycle, after the bills still due", money(Math.max(0, r.free)))}
                {r.verdict === "fits" && row("Left after it", money(r.leftAfter))}
                {r.verdict !== "fits" && row("Short this cycle by", money(r.shortBy))}
                {r.monthsToSave !== null && row("Months of your savings to put it aside", `About ${r.monthsToSave}`)}
              </div>
            )}
            {kind === "once" && r.goalsMoveBack && (
              <p className="text-xs" style={{ color: T.mute }}>Saving for it first moves your goals back about {r.monthsToSave} {r.monthsToSave === 1 ? "month" : "months"}.</p>
            )}
            {kind === "once" && r.safetyNet && (
              <p className="text-xs" style={{ color: T.mute }}>
                {r.safetyNet.holdsIt
                  ? `From your safety net, it would go from ${r.safetyNet.monthsNow} to ${r.safetyNet.monthsAfter} months of essentials.`
                  : `Your safety net doesn't hold this much: it covers ${r.safetyNet.monthsNow} months of essentials.`}
              </p>
            )}

            {kind === "monthly" && (
              <div>
                {row(usual.fromThisCycle ? "Left this cycle (no cycle has finished yet)" : "Left in your usual month", money(r.free))}
                {r.verdict === "fits" && row("Left after it", money(r.leftAfter))}
                {r.verdict !== "fits" && row("Short each month by", money(r.shortBy))}
                {row("A year of it", money(r.perYear))}
                {r.shareOfIncomePct !== null && row("Share of your income", `${r.shareOfIncomePct}%`)}
              </div>
            )}
            {kind === "monthly" && r.verdict === "save_less" && goalsActive > 0 && (
              <p className="text-xs" style={{ color: T.mute }}>Your goals would then fill more slowly.</p>
            )}
          </section>
        )}

        <p className="text-xs" style={{ color: T.mute }}>Nothing here is saved. Lira prices use your current lira rate.</p>
      </div>
    </main>
  );
}
