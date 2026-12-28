"use client";

// Where savings are kept (docs/plans/savings-kept-in.md): the choice Setup's safety net and Edit goal share.
import type { ReactNode } from "react";
import { useTheme } from "../../contexts/ThemeContext";
import type { LocalFinancials } from "../../lib/localData";
import { KEPT_IN, keptInSaid, type KeptIn } from "../../lib/keptIn";

const APART = "apart";

/** Nothing with no tracked balance: there's none to pick. */
export default function KeptInSelect({ id, label, value, financials, onPick, apart }: {
  id: string;
  /** The field's label, in its own form's style. */
  label: ReactNode;
  value: KeptIn;
  financials: LocalFinancials;
  onPick: (keptIn: KeptIn) => void;
  /** What "Not in a tracked balance" does, shown while it's picked. */
  apart?: string;
}) {
  const T = useTheme();
  const balances = financials.trackedBalances ?? [];
  if (balances.length === 0) return null;
  return (
    <div>
      {label}
      <select
        id={id}
        className="w-full rounded-xl px-4 py-2.5 text-sm"
        style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none" }}
        value={!keptInSaid(financials, value) ? "" : value ?? APART}
        onChange={(e) => onPick(e.target.value === "" ? undefined : e.target.value === APART ? null : e.target.value)}
        aria-describedby={`${id}-help`}
      >
        <option value="">{KEPT_IN.unsaid}</option>
        <option value={APART}>{KEPT_IN.apart}</option>
        {balances.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
      <p id={`${id}-help`} className="text-[11px] mt-1.5 px-1" style={{ color: T.mute }}>{value === null && apart ? apart : KEPT_IN.help}</p>
    </div>
  );
}
