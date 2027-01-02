"use client";

import { useRef } from "react";
import { useDialogFocus } from "./useDialogFocus";
import { useBack } from "./useDismiss";
import { useTheme } from "../contexts/ThemeContext";
import { PM_OPTIONS } from "./form/Primitives";
import { PAID_WITH, paidWithName, type PaidWith } from "../lib/paidWith";
import type { StoredCard } from "../lib/localData";

/**
 * Asked when a payment is logged for a bill that doesn't say how it's paid (lib/paidWith.ts, mustAskPaidWith): one button
 * for cash, one for each saved card, one for anything else. A choice logs the payment and is kept on the bill. "Not now",
 * Escape, a tap outside and Back log nothing.
 */
export default function PaidWithDialog({ bill, about, cards, onPick, onClose }: {
  bill: string;
  /** The payment asked about, "$50.00, due 15/10/2026". */
  about: string;
  cards: StoredCard[];
  onPick: (way: PaidWith) => void;
  onClose: () => void;
}) {
  const T = useTheme();
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref, true, onClose);
  useBack(onClose);
  const icon = (m: PaidWith["paymentMethod"]) => PM_OPTIONS.find((o) => o.value === m)!.icon;
  const ways: PaidWith[] = [
    { paymentMethod: "cash" },
    ...cards.map((c): PaidWith => ({ paymentMethod: "card", cardId: c.id, cardLabel: c.label })),
    { paymentMethod: "other" },
  ];
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.6)" }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="paid-with-title"
        aria-describedby="paid-with-about"
        className="w-full max-w-sm rounded-2xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto"
        style={{ background: T.panel, border: `1px solid ${T.line}` }}
      >
        <p id="paid-with-title" className="text-sm font-semibold break-words" style={{ color: T.text }}>{PAID_WITH.title(bill)}</p>
        <p id="paid-with-about" className="text-xs mt-1 tabular-nums" style={{ color: T.mute }}>{about}</p>
        <div className="flex flex-col gap-2 mt-4">
          {ways.map((way) => (
            <button
              key={way.cardId ?? way.paymentMethod}
              type="button"
              onClick={() => onPick(way)}
              className="w-full px-3 py-2.5 rounded-xl text-sm text-start hover:opacity-90"
              style={{ background: T.panelSoft, color: T.text, border: `1px solid ${T.line}` }}
            >
              <span aria-hidden="true">{icon(way.paymentMethod)} </span>{paidWithName(way)}
            </button>
          ))}
        </div>
        <p className="text-xs mt-3" style={{ color: T.mute }}>{PAID_WITH.lead}</p>
        <button type="button" onClick={onClose} className="mt-4 px-3 py-2 rounded-xl text-sm" style={{ color: T.mute, border: `1px solid ${T.line}` }}>{PAID_WITH.cancel}</button>
      </div>
    </div>
  );
}
