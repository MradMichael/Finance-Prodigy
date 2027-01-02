"use client";

// Can I afford it? (owner, 21 Dec 2026: "Build everything till the end"; plan docs/plans/can-i-afford-it.md).
// Type a price, one payment or every month, and see what it does to your month. Reads your data, saves nothing.
// Every sentence here is a draft for the owner's word.
import { useState } from "react";
import type { LocalFinancials, Currency } from "../../lib/localData";
import { lbpRateOf, makeToUSDLive, moneyMaxFor, ledgerCodes } from "../../lib/localData";
import type { DashboardPayload } from "../../lib/computeDashboard";
import { checkAffordability, affordInputsFor, type AffordKind, type AffordResult } from "../../lib/affordability";
import { overdueBillsNote } from "../../lib/billsBeforePayday";
import { parseAmount } from "../../lib/amount";
import { useTheme } from "../../contexts/ThemeContext";
import { SERIF, money } from "./shared";
import { Label, MoneyInput, CurrencyToggle } from "../form/Primitives";
import { t, tn } from "../../lib/words";
import { number, percent } from "../../lib/figures";

const KINDS: { value: AffordKind; label: string }[] = [
  { value: "once", get label() { return t("One payment"); } },
  { value: "monthly", get label() { return t("Every month"); } },
];

/** The one sentence at the top of the answer. */
export function affordHeadline(r: AffordResult, kind: AffordKind): string {
  switch (r.verdict) {
    case "fits": return kind === "monthly" ? t("Yes. After your usual month you'd still have {amount} left.", { amount: money(r.leftAfter) }) : t("Yes. It fits in what's left this cycle.");
    case "save_first": return t("Not from this cycle. You'd need to save for it first.");
    case "no_plan": return t("Not from this cycle, and nothing goes to savings each month yet.");
    case "save_less": return t("Only if you save less: {now} a month would become {then}.", { now: money(r.savingsAfter! + r.shortBy), then: money(r.savingsAfter!) });
    case "doesnt_fit": return t("It doesn't fit: you'd be {amount} short each month, even after saving nothing.", { amount: money(r.shortAfterSavings!) });
    default: return "";
  }
}

export default function AffordScreen({ financials, dashData }: { financials: LocalFinancials; dashData: DashboardPayload }) {
  const T = useTheme();
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState<Currency>("USD");
  const [kind, setKind] = useState<AffordKind>("once");

  const codes = ledgerCodes(financials);
  const toUSD = makeToUSDLive(financials);
  const parsed = parseAmount(price);
  const priceUSD = parsed === null ? NaN : toUSD(parsed, currency);

  const inputs = affordInputsFor(financials, dashData, priceUSD, kind);
  const r = checkAffordability(inputs);
  const goalsActive = inputs.goalsActive;
  const overdueNote = overdueBillsNote(inputs.billsOverdue ?? 0);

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
          <h1 className="text-3xl mt-1" style={SERIF}>{t("Can I afford it?")}</h1>
          <p className="text-sm mt-2" style={{ color: T.mute }}>{t("Check a price against your month before you spend.")}</p>
        </div>

        <div className="rounded-2xl p-5 space-y-3" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="afford-price">{t("Price")}</Label>
              <MoneyInput id="afford-price" value={price} onChange={setPrice} placeholder="0" max={moneyMaxFor(currency, lbpRateOf(financials), financials.rates)} />
            </div>
            <div>
              <Label>{t("Currency")}</Label>
              <CurrencyToggle value={currency} onChange={setCurrency} codes={codes} />
            </div>
          </div>
          <div>
            <Label>{t("How you pay")}</Label>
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
          <p className="text-sm" style={{ color: T.mute }}>{t("Set your monthly income in Setup to check a price here.")}</p>
        )}

        {r.verdict !== "no_income" && r.verdict !== "no_price" && (
          <section aria-label={t("Answer")} className="rounded-2xl p-5 space-y-3" style={{ background: T.panel, border: `1px solid ${tone}` }}>
            <p className="text-lg" style={{ ...SERIF, color: tone }}>{affordHeadline(r, kind)}</p>

            {kind === "once" && (
              <div>
                {row(inputs.fromYearPlan ? t("Free this cycle, after what's still due and your year plan's savings") : inputs.debtsStillDue > 0 ? t("Free this cycle, after bills and debt payments still due") : t("Free this cycle, after the bills still due"), money(Math.max(0, r.free)))}
                {overdueNote && <p className="text-xs pb-1.5" style={{ color: T.mute }}>{overdueNote}</p>}
                {r.verdict === "fits" && row(t("Left after it"), money(r.leftAfter))}
                {r.verdict !== "fits" && row(t("Short this cycle by"), money(r.shortBy))}
                {r.monthsToSave !== null && row(t("Months of your savings to put it aside"), t("About {n}", { n: number(r.monthsToSave) }))}
              </div>
            )}
            {kind === "once" && r.goalsMoveBack && (
              <p className="text-xs" style={{ color: T.mute }}>{tn(r.monthsToSave ?? 0, "Saving for it first moves your goals back about {n} month.", "Saving for it first moves your goals back about {n} months.")}</p>
            )}
            {kind === "once" && r.safetyNet && (
              <p className="text-xs" style={{ color: T.mute }}>
                {r.safetyNet.holdsIt
                  ? t("From your safety net, it would go from {now} to {after} months of essentials.", { now: number(r.safetyNet.monthsNow), after: number(r.safetyNet.monthsAfter) })
                  : t("Your safety net doesn't hold this much: it covers {now} months of essentials.", { now: number(r.safetyNet.monthsNow) })}
              </p>
            )}

            {kind === "monthly" && (
              <div>
                {row(inputs.fromYearPlan ? t("Left over in an average cycle of your year plan") : inputs.usualFromThisCycle ? t("Left this cycle (no cycle has finished yet)") : t("Left in your usual month"), money(r.free))}
                {r.verdict === "fits" && row(t("Left after it"), money(r.leftAfter))}
                {r.verdict !== "fits" && row(t("Short each month by"), money(r.shortBy))}
                {row(t("A year of it"), money(r.perYear))}
                {r.shareOfIncomePct !== null && row(t("Share of your income"), percent(r.shareOfIncomePct))}
              </div>
            )}
            {kind === "monthly" && r.verdict === "save_less" && goalsActive > 0 && (
              <p className="text-xs" style={{ color: T.mute }}>{t("Your goals would then fill more slowly.")}</p>
            )}
          </section>
        )}

        <p className="text-xs" style={{ color: T.mute }}>{t("Nothing here is saved.")} {codes.length > 2 ? t("Other currencies use today's rates.") : t("Lira prices use your current lira rate.")}</p>
      </div>
    </main>
  );
}
