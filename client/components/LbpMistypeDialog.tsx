"use client";

import { useRef } from "react";
import { useTheme } from "../contexts/ThemeContext";
import { useDialogFocus } from "./useDialogFocus";
import { number } from "../lib/figures";
import { tx } from "./words";
import { t } from "../lib/words";

/** What a low lira amount is, where it isn't a purchase or a goal payment. */
export type LbpAbout = "debt" | "moneyIn";

/**
 * "Is this lira amount really USD?" (session 42, owner-approved item 2), asked when a lira amount is under
 * LBP_MISTYPE_THRESHOLD (lib/entryGuards.ts). R7 (session 51 review; InputPanel split, step S2): written once
 * here; it was written out in InputPanel and in EditTransactionSheet.
 *
 * `amount` is the lira figure as typed (LBP, native). `onFix` closes it ("Let me fix the currency", a tap
 * outside, and Escape where `closeOnEscape` is set: the entry form and the edit sheet both set it, session 52).
 * `onSave` closes it and goes ahead.
 */
export default function LbpMistypeDialog({ amount, onFix, onSave, closeOnEscape = false, forGoal = false, about, currency = "LBP" }: {
  amount: number;
  onFix: () => void;
  onSave: () => void;
  closeOnEscape?: boolean;
  /** Item 3 (owner, session 57; words approved): a goal payment, whose box can't switch currency. */
  forGoal?: boolean;
  /** TODO 138 (owner, session 69's follow-ups; words approved): a debt's balance (L1), or money coming in (L2), not a purchase. */
  about?: LbpAbout;
  /** 9-N phase 4b: the amount's currency, LBP when not given. Another one (only at 1,000 or more per dollar, IRR, VND) reads the same words with its code (DRAFT). */
  currency?: string;
}) {
  const T = useTheme();
  const ref = useRef<HTMLDivElement>(null);
  // A11Y-02, and Escape through the same hook: only the topmost dialog acts, so a sheet under this one stays.
  useDialogFocus(ref, true, closeOnEscape ? onFix : undefined);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.6)" }}
      // Session 52 (owner): its clicks stay here. In the edit sheet it sits inside the sheet's backdrop, whose
      // click closes the sheet; an answer used to close the sheet too, and the edit in progress went.
      onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onFix(); }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={t("Confirm low {currency} amount", { currency })}
        className="w-full max-w-sm rounded-2xl p-6 shadow-2xl"
        style={{ background: T.panel, border: `1px solid ${T.line}` }}
      >
        <p className="text-[10px] uppercase tracking-widest font-semibold mb-2" style={{ color: T.brass }}>{t("Double-check this amount")}</p>
        <p className="text-sm mb-5" style={{ color: T.text }}>
          {forGoal ? (
            tx("{amount} is unusually low for a goal payment. Did you mean a larger amount?", { amount: <strong>{number(amount)} {currency}</strong> })
          ) : about === "debt" ? (
            tx("{amount} is unusually low for a debt. Did you mean to enter this in USD instead?", { amount: <strong>{number(amount)} {currency}</strong> })
          ) : about === "moneyIn" ? (
            tx("{amount} is unusually low for money coming in. Did you mean to enter this in USD instead?", { amount: <strong>{number(amount)} {currency}</strong> })
          ) : (
            tx("{amount} is unusually low for a real purchase — most things this cheap are actually meant to be USD. Did you mean to log this in USD instead?", { amount: <strong>{number(amount)} {currency}</strong> })
          )}
        </p>
        <div className="flex flex-col gap-2">
          <button
            onClick={onFix}
            className="w-full py-2.5 rounded-xl text-sm font-semibold hover:opacity-90"
            style={{ background: T.jade, color: T.ink }}
          >
            {forGoal ? t("Let me fix the amount") : t("Let me fix the currency")}
          </button>
          <button
            onClick={onSave}
            className="w-full py-2.5 rounded-xl text-sm hover:opacity-90"
            style={{ background: T.panelSoft, color: T.mute, border: `1px solid ${T.line}` }}
          >
            {t("No, save it as {amount}", { amount: `${number(amount)} ${currency}` })}
          </button>
        </div>
      </div>
    </div>
  );
}
