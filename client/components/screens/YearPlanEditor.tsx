"use client";

// Changing the year plan (docs/plans/year-plan.md, part 5): living money, the order, and amounts from a cycle on. The page
// below shows each change at once; nothing is stored until Save. Every sentence here is a draft for the owner's word.
import { useState } from "react";
import type { LocalFinancials } from "../../lib/localData";
import { lbpRateOf, moneyMaxFor, paydayOf } from "../../lib/localData";
import type { YearPlan, YearPlanSettings } from "../../lib/yearPlan";
import { PAY, amountsSet, movePot, removeAmount, setAmount } from "../../lib/yearPlanEdit";
import { cycleName, potName } from "../../lib/yearPlanWords";
import { parseAmount } from "../../lib/amount";
import { asCycleKey } from "../../lib/period";
import { useTheme } from "../../contexts/ThemeContext";
import { currencySign, fmtCur, money } from "./shared";
import { Label, MoneyInput, PrimaryBtn } from "../form/Primitives";
import { t } from "../../lib/words";

/** What's being typed: the living money as its box holds it, and the rest as it would be saved. */
export interface YearPlanDraft { living: string; settings: YearPlanSettings }

export function YearPlanEditor({ financials, plan, draft, suggested, onDraft, onSave, onCancel, onRemove }: {
  financials: LocalFinancials;
  /** The plan as the draft makes it. */
  plan: YearPlan;
  draft: YearPlanDraft;
  suggested: number;
  onDraft: (d: YearPlanDraft) => void;
  onSave: () => void; onCancel: () => void;
  /** Only when there's a saved plan to take away. */
  onRemove?: () => void;
}) {
  const T = useTheme();
  const payday = paydayOf(financials);
  const maxFor = (currency: string) => moneyMaxFor(currency, lbpRateOf(financials), financials.rates);
  const things = [{ key: PAY, name: t("Expected pay"), currency: "USD" as const }, ...plan.pots.map((p) => ({ key: p.key, name: potName(p), currency: p.currency }))];
  const change = (settings: YearPlanSettings) => onDraft({ ...draft, settings });

  const [what, setWhat] = useState<string>(PAY);
  const [amount, setAmt] = useState("");
  const [from, setFrom] = useState<string>(plan.cycles[0].key);
  const [only, setOnly] = useState(false);
  const thing = things.find((x) => x.key === what) ?? things[0];
  const typed = parseAmount(amount);

  function add() {
    if (typed === null) return;
    change(setAmount(draft.settings, thing.key, asCycleKey(from), typed, only, payday));
    setAmt("");
  }

  const shown = plan.pots.map((p) => p.key);
  const small = "text-xs px-2 py-1 rounded-lg disabled:opacity-30 transition-opacity";
  const box = { background: T.panelSoft, border: `1px solid ${T.line}`, color: T.text, outline: "none" };
  return (
    <section aria-label={t("Change the plan")} className="rounded-2xl p-5 space-y-5" style={{ background: T.panel, border: `1px solid ${T.brass}` }}>
      <div>
        <Label htmlFor="year-living">{t("Living money for a cycle")} ($)</Label>
        <MoneyInput id="year-living" value={draft.living} onChange={(living) => onDraft({ ...draft, living })} placeholder="0" max={maxFor("USD")} />
        <p className="text-xs mt-1" style={{ color: T.mute }}>{t("ESSA suggests {amount}.", { amount: money(suggested) })}</p>
      </div>

      {plan.pots.length > 0 && (
        <div>
          <h2 className="text-sm" style={{ color: T.text }}>{t("The order")}</h2>
          <ol aria-label={t("The order")} className="mt-1">
            {plan.pots.map((p, i) => (
              <li key={p.key} className="flex items-center justify-between gap-3 py-1.5 text-sm" style={{ borderTop: i > 0 ? `1px solid ${T.line}` : undefined, color: T.text }}>
                <span className="min-w-0">{i + 1}. {potName(p)}</span>
                <span className="shrink-0">
                  <button type="button" disabled={i === 0} onClick={() => change(movePot(draft.settings, shown, p.key, -1))} aria-label={t("Move {name} up in priority", { name: potName(p) })} className={small} style={{ color: T.mute }}>↑</button>
                  <button type="button" disabled={i === shown.length - 1} onClick={() => change(movePot(draft.settings, shown, p.key, 1))} aria-label={t("Move {name} down in priority", { name: potName(p) })} className={small} style={{ color: T.mute }}>↓</button>
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}

      <div className="space-y-3">
        <div>
          <h2 className="text-sm" style={{ color: T.text }}>{t("Amounts you set")}</h2>
          <p className="text-xs mt-1" style={{ color: T.mute }}>{t("With no amount set, the money left goes to the first in the order that isn't ready, then to the next.")}</p>
        </div>
        <ul aria-label={t("Amounts you set")} className="space-y-1">
          {things.flatMap((x) => amountsSet(draft.settings, x.key, payday).map((c) => {
            const values = { name: x.name, amount: fmtCur(c.amount, x.currency), cycle: cycleName(financials, c.from) };
            return (
              <li key={`${x.key} ${c.from}`} className="flex items-baseline justify-between gap-3 text-sm" style={{ color: T.text }}>
                <span>{c.only ? t("{name}: {amount} in {cycle} only", values) : t("{name}: {amount} a cycle from {cycle}", values)}</span>
                <button type="button" onClick={() => change(removeAmount(draft.settings, x.key, c.from, payday))} aria-label={t("Remove the amount for {name}, {cycle}", { name: x.name, cycle: values.cycle })} className="text-xs underline shrink-0" style={{ color: T.mute }}>{t("Remove")}</button>
              </li>
            );
          }))}
        </ul>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div>
            <Label htmlFor="year-what">{t("Amount for")}</Label>
            <select id="year-what" value={thing.key} onChange={(e) => setWhat(e.target.value)} className="w-full rounded-xl px-3 py-2.5 text-sm" style={box}>
              {things.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}
            </select>
          </div>
          <div>
            <Label htmlFor="year-amount">{t("Amount")} ({currencySign(thing.currency)})</Label>
            <MoneyInput id="year-amount" value={amount} onChange={setAmt} placeholder="0" max={maxFor(thing.currency)} />
          </div>
          <div>
            <Label htmlFor="year-from">{t("From the cycle")}</Label>
            <select id="year-from" value={from} onChange={(e) => setFrom(e.target.value)} className="w-full rounded-xl px-3 py-2.5 text-sm" style={box}>
              {plan.cycles.map((c) => <option key={c.key} value={c.key}>{cycleName(financials, c.key)}</option>)}
            </select>
          </div>
        </div>
        {thing.key === PAY && <p className="text-xs" style={{ color: T.mute }}>{t("Everything the cycle brings in, gifts and other income included.")}</p>}
        <div className="grid grid-cols-2 gap-2">
          {[false, true].map((one) => (
            <button key={String(one)} type="button" onClick={() => setOnly(one)} aria-pressed={only === one} className="py-2 rounded-xl text-xs font-medium"
              style={{ background: only === one ? T.jade + "22" : T.panelSoft, border: `1px solid ${only === one ? T.jade : T.line}`, color: only === one ? T.jade : T.mute }}>
              {one ? t("That cycle only") : t("From then on")}
            </button>
          ))}
        </div>
        <PrimaryBtn small onClick={add} disabled={typed === null} color={T.brass}>{t("Add the amount")}</PrimaryBtn>
      </div>

      <div className="space-y-2" style={{ borderTop: `1px solid ${T.line}`, paddingTop: 16 }}>
        <p className="text-xs" style={{ color: T.mute }}>{t("The page below already shows your changes. They're kept once you press Save.")}</p>
        <PrimaryBtn onClick={onSave} disabled={parseAmount(draft.living) === null}>{t("Save")}</PrimaryBtn>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={onCancel} className="text-xs px-3 py-1.5 rounded-lg" style={{ border: `1px solid ${T.line}`, color: T.mute }}>{t("Cancel")}</button>
          {onRemove && <button type="button" onClick={() => { if (confirm(t("Remove your year plan? ESSA goes back to its own suggestion. Your goals, debts and entries stay as they are."))) onRemove(); }} className="text-xs px-3 py-1.5 rounded-lg" style={{ border: `1px solid ${T.line}`, color: T.coral }}>{t("Remove the plan")}</button>}
        </div>
      </div>
    </section>
  );
}
