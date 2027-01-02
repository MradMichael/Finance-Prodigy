"use client";

// "What if", the last section of the Year plan page (docs/plans/year-plan.md, part 9). What's typed here stays here: nothing is
// saved. Every sentence is a draft for the owner's word.
import { useState } from "react";
import { lbpRateOf, moneyMaxFor, type LocalFinancials } from "../../lib/localData";
import type { DashboardPayload } from "../../lib/computeDashboard";
import type { YearPlan, YearPlanSettings } from "../../lib/yearPlan";
import { whatIf, whatIfLines } from "../../lib/yearPlanWhatIf";
import { potName } from "../../lib/yearPlanWords";
import { parseAmount } from "../../lib/amount";
import { useTheme } from "../../contexts/ThemeContext";
import { currencySign } from "./shared";
import { Label, MoneyInput } from "../form/Primitives";
import { t } from "../../lib/words";

export function YearPlanWhatIf({ financials, dashData, settings, plan }: { financials: LocalFinancials; dashData: DashboardPayload; settings: YearPlanSettings; plan: YearPlan }) {
  const T = useTheme();
  const [over, setOver] = useState("");
  const [what, setWhat] = useState("");
  const [more, setMore] = useState("");
  const pot = plan.pots.find((p) => p.key === what) ?? plan.pots[0];
  const livingOver = parseAmount(over) ?? 0, amount = parseAmount(more) ?? 0;
  const tried = livingOver > 0 || amount > 0
    ? whatIfLines(financials, whatIf(financials, dashData, settings, { livingOver, ...(pot && amount > 0 ? { more: { pot: pot.key, amount } } : {}) }))
    : null;
  const maxFor = (currency: string) => moneyMaxFor(currency, lbpRateOf(financials), financials.rates);
  return (
    <section aria-label={t("What if")} className="rounded-2xl px-5 py-4 space-y-3" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
      <div>
        <h2 className="text-sm" style={{ color: T.text }}>{t("What if")}</h2>
        <p className="text-xs mt-1" style={{ color: T.mute }}>{t("Try an amount and see what moves. Nothing here is saved.")}</p>
      </div>
      <div>
        <Label htmlFor="if-living">{t("Living money goes over, each cycle, by")} ($)</Label>
        <MoneyInput id="if-living" value={over} onChange={setOver} placeholder="0" max={maxFor("USD")} />
      </div>
      {pot && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <Label htmlFor="if-what">{t("What costs more")}</Label>
            <select id="if-what" value={pot.key} onChange={(e) => setWhat(e.target.value)} className="w-full rounded-xl px-3 py-2.5 text-sm" style={{ background: T.panelSoft, border: `1px solid ${T.line}`, color: T.text, outline: "none" }}>
              {plan.pots.map((p) => <option key={p.key} value={p.key}>{potName(p)}</option>)}
            </select>
          </div>
          <div>
            <Label htmlFor="if-more">{t("More by")} ({currencySign(pot.currency)})</Label>
            <MoneyInput id="if-more" value={more} onChange={setMore} placeholder="0" max={maxFor(pot.currency)} />
          </div>
        </div>
      )}
      <div role="status" className="text-sm" style={{ color: T.mute }}>
        {tried && (
          <>
            <p style={{ color: T.text }}>{tried.title}</p>
            {tried.lines.map((line) => <p key={line} className="mt-1">{line}</p>)}
          </>
        )}
      </div>
    </section>
  );
}
