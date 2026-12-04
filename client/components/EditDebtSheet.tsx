"use client";

import { useState, useRef } from "react";
import { useDialogFocus } from "./useDialogFocus";
import { useDismiss } from "./useDismiss";
import type { LocalFinancials, StoredDebt } from "../lib/localData";
import { derivedDebtBalance, debtPaidSoFar, debtPayoff, buildDebtAdjustmentTx, roundMoney, moneyMaxFor, edited, lbpRateOf, fmtDate } from "../lib/localData";
import { fmtCur } from "./screens/shared";
import { useTheme } from "../contexts/ThemeContext";
import { Label, FocusInput, MoneyInput, DateFieldDMY } from "./form/Primitives";
import { parseAmount, overLimit } from "../lib/amount";
import { debtEntriesLeftOut, fixFirstSentence } from "../lib/missingEntries";
import { NotCountedLine } from "./MissingLines";

/**
 * Shared edit surface for a debt -- opened from InputPanel's Manage tab and
 * from DebtsScreen alike, so there is exactly one implementation of "what
 * editing a debt looks like," not one per screen (the same duplication shape
 * that has already produced five real bugs in this codebase: recurring
 * display, goal-contribution logic, LBP formatters -- see docs/AUDIT_2026-08.md).
 * Ported from InputPanel's former inline edit-debt form. TODO 147: the Balance
 * is saved by Save, like the other fields (it was saved when its box was left).
 */
export default function EditDebtSheet({
  debt, financials, onChange, onClose,
}: {
  debt: StoredDebt;
  financials: LocalFinancials;
  onChange: (updated: LocalFinancials) => void;
  onClose: () => void;
}) {
  const T = useTheme();
  const sheetRef = useRef<HTMLDivElement>(null);
  useDialogFocus(sheetRef, true, onClose); // A11Y-02: a named modal dialog, focus in and back; U8 (session 32): Escape closes it
  const dismiss = useDismiss(sheetRef, onClose); // TODO 146: a tap outside, and Back
  const update = (patch: Partial<LocalFinancials>) => onChange({ ...financials, ...patch });

  const [name,    setName]    = useState(debt.name);
  // TODO 152: a missing figure starts empty, never "null" or 0, and stays missing unless a figure is typed.
  const [apr,     setApr]     = useState(debt.apr === null ? "" : String(debt.apr));
  const [min,     setMin]     = useState(debt.minPayment === null ? "" : String(debt.minPayment));
  const balanceMissing = debt.openingBalance === null;
  const paidSoFar = roundMoney(debtPaidSoFar(debt, financials.transactions, financials));
  const [opened,  setOpened]  = useState(debt.openedDate ?? "");
  // Phase 2.6.4 step 3: null = show the live derived value. What is typed is a draft until Save (TODO 147).
  const [balanceInput, setBalanceInput] = useState<string | null>(null);

  const balance = derivedDebtBalance(debt, financials.transactions, financials);
  // Session 68's plan, step A (owner approved, session 69, D4 (a)): a paid-off debt shows 0, not a blank field, and
  // says why; the field stays editable (a typed balance is a correction, as before). A 0 balance is always paid off.
  const payoff = debtPayoff(debt, financials.transactions, financials);
  // PR B2 (E3): payments whose amount is missing are left out of the balance shown and of what's been paid, so a balance typed
  // now is corrected (or opened) against a figure without them; once they're fixed the balance moves again by their amounts.
  const leftOut = debtEntriesLeftOut(debt.id, financials);

  // TODO 147 (AUDIT 2.4.195): an empty or unreadable box is no change. It read as 0 and paid the debt off. A typed 0 is 0.
  function typedBalance(): number | null {
    const n = parseAmount(balanceInput ?? "");
    return n === null ? null : Math.max(0, n);
  }

  function save() {
    if (!name.trim()) return;
    // A different Balance is a correction entry, in this same write; the debt's own openingBalance isn't edited. Mirrors
    // SetupScreen's commitEfBalance, but with the OPPOSITE sign: derivedDebtBalance SUBTRACTS from openingBalance
    // (derivedEfBalance ADDS contributions), so a correction here is `current - stated`, not `stated - current`.
    const typedApr = parseAmount(apr), typedMin = parseAmount(min);
    const kept = { apr: typedApr === null ? (debt.apr === null ? null : 0) : Math.max(0, typedApr), minPayment: typedMin ?? (debt.minPayment === null ? null : 0) };
    // TODO 152 (owner, 2026-12-01): a debt whose balance is missing has no figure to correct. A balance typed for it becomes
    // its opening balance, with what's been paid to it added, so its balance is what was typed; no correction entry.
    if (balanceMissing) {
      const typed = typedBalance();
      const opening = typed === null ? null : roundMoney(typed + paidSoFar);
      update({ debts: financials.debts.map((d) => d.id !== debt.id ? d : edited({ ...d, name: name.trim(), ...kept, openedDate: opened || undefined, ...(opening === null ? {} : { openingBalance: opening, balance: opening }) })) });
      onClose();
      return;
    }
    const stated = typedBalance() ?? balance;
    const delta = roundMoney(balance - stated);
    update({
      debts: financials.debts.map((d) => d.id !== debt.id ? d : edited({
        ...d, name: name.trim(),
        ...kept,
        openedDate: opened || undefined,
      })),
      ...(delta !== 0 ? { transactions: [buildDebtAdjustmentTx(debt, delta, { stated, base: balance }), ...financials.transactions] } : {}),
    });
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.6)" }}
      {...dismiss}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-debt-title"
        className="w-full max-w-sm rounded-2xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto"
        style={{ background: T.panel, border: `1px solid ${T.line}` }}
      >
        <div className="flex items-center justify-between mb-4">
          <p id="edit-debt-title" className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.jade }}>Edit debt</p>
          <button onClick={onClose} aria-label="Close" className="text-lg leading-none" style={{ color: T.mute }}>✕</button>
        </div>

        <div className="space-y-2.5">
          <div>
            <Label htmlFor="edit-debt-name">Name</Label>
            <FocusInput id="edit-debt-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label htmlFor="edit-debt-balance">Balance ({debt.currency === "LBP" ? "L£" : "$"})</Label>
              <input
                id="edit-debt-balance"
                type="number" inputMode="decimal" min="0" step="1"
                className="w-full rounded-lg px-3 py-2 text-sm tabular-nums"
                style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none" }}
                value={balanceInput ?? (balanceMissing ? "" : balance)}
                onChange={(e) => setBalanceInput(e.target.value)}
                // Left empty, it shows the balance again: the placeholder would read as a 0 that Save doesn't write.
                onBlur={() => { if (typedBalance() === null) setBalanceInput(null); }}
                placeholder="0"
                aria-describedby={[balanceMissing ? "edit-debt-opening-line" : payoff.paidOff ? "edit-debt-paid-off" : null, leftOut.length > 0 ? "edit-debt-left-out" : null].filter(Boolean).join(" ") || undefined}
              />
            </div>
            <div><Label htmlFor="edit-debt-apr">APR (%)</Label><FocusInput id="edit-debt-apr" type="number" inputMode="decimal" min="0" step="0.1" value={apr} onChange={(e) => setApr(e.target.value)} placeholder="0" /></div>
            <div><Label htmlFor="edit-debt-min">Min/mo</Label><MoneyInput id="edit-debt-min" value={min} onChange={setMin} placeholder="0" max={moneyMaxFor(debt.currency, lbpRateOf(financials))} /></div>
          </div>
          {leftOut.length > 0 && (
            <div id="edit-debt-left-out" className="px-1 space-y-1">
              <NotCountedLine names={leftOut} className="text-[11px]" />
              <p className="text-[11px]" style={{ color: T.mute }}>{fixFirstSentence(leftOut)}</p>
            </div>
          )}
          {balanceMissing && (
            <p id="edit-debt-opening-line" className="text-[11px] px-1" style={{ color: T.mute }}>
              {paidSoFar > 0
                ? `The balance you type, plus the ${fmtCur(paidSoFar, debt.currency)} already paid, becomes this debt's opening balance. No correction entry is added.`
                : "The balance you type becomes this debt's opening balance. No correction entry is added."}
            </p>
          )}
          {payoff.paidOff && !balanceMissing && (
            <p id="edit-debt-paid-off" className="text-[11px] px-1" style={{ color: T.mute }}>
              {payoff.on
                ? `Paid off on ${fmtDate(payoff.on)}. Type a balance only if you still owe something; it's saved as a correction.`
                : "Paid off. Type a balance only if you still owe something; it's saved as a correction."}
            </p>
          )}
          <div>
            <Label htmlFor="edit-debt-opened">Opened date (when this debt started)</Label>
            <DateFieldDMY id="edit-debt-opened" value={opened} onChange={setOpened} />
          </div>
        </div>

        <div className="flex gap-2 mt-5">
          <button onClick={save} disabled={overLimit(min, moneyMaxFor(debt.currency, lbpRateOf(financials))) /* TODO 152, PR C (M9) */} className="flex-1 px-3 py-2 rounded-xl text-sm font-semibold hover:opacity-90 disabled:opacity-40 disabled:pointer-events-none" style={{ background: T.jade, color: T.ink }}>Save</button>
          <button onClick={onClose} className="px-3 py-2 rounded-xl text-sm hover:opacity-70" style={{ color: T.mute }}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
