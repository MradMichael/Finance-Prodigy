"use client";

import { useRef, useState } from "react";
import { useDialogFocus } from "./useDialogFocus";
import { useDismiss } from "./useDismiss";
import type { LocalFinancials, StoredDebt } from "../lib/localData";
import { derivedDebtBalance, debtPaidSoFar, debtPayoff, buildDebtAdjustmentTx, roundMoney, moneyMaxFor, edited, lbpRateOf, fmtDate } from "../lib/localData";
import { fmtCur, currencySign } from "./screens/shared";
import { useTheme } from "../contexts/ThemeContext";
import { Label, FocusInput, MoneyInput, NumberInput, DateFieldDMY } from "./form/Primitives";
import { useTypedField, elsewhere, elsewhereId, describedBy, ElsewhereLine, named } from "./form/typedField";
import { parseAmount, overLimit } from "../lib/amount";
import { debtEntriesLeftOut, fixFirstSentence } from "../lib/missingEntries";
import { NotCountedLine } from "./MissingLines";
import { t } from "../lib/words";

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

  const balanceMissing = debt.openingBalance === null;
  const paidSoFar = roundMoney(debtPaidSoFar(debt, financials.transactions, financials));
  const balance = derivedDebtBalance(debt, financials.transactions, financials);
  const cur = debt.currency;
  // TODO 151 (owner-approved 2026-12-07): Edit asset's rule, field by field (components/form/typedField.tsx). An untouched
  // box shows the debt as it is now (`debt` is the page's current one); Save writes only the fields typed that differ from
  // the debt at Save, and with nothing changed writes nothing and stamps nothing. A field typed here and also changed on
  // another device says so under it (Q1). TODO 152: a missing figure shows empty, never "null" or 0, and stays missing
  // unless a figure is typed.
  const name = useTypedField(debt.name, (v) => v);
  const apr = useTypedField(debt.apr, (v) => (v === null ? "" : String(v)));
  const min = useTypedField(debt.minPayment, (v) => (v === null ? "" : String(v)));
  const opened = useTypedField(debt.openedDate ?? "", (v) => v);
  // Phase 2.6.4 step 3: untouched shows the live derived value. What is typed is a draft until Save (TODO 147).
  const balanceBox = useTypedField(balanceMissing ? null : balance, (v) => (v === null ? "" : String(v)));
  // Session 68's plan, step A (owner approved, session 69, D4 (a)): a paid-off debt shows 0, not a blank field, and
  // says why; the field stays editable (a typed balance is a correction, as before). A 0 balance is always paid off.
  const payoff = debtPayoff(debt, financials.transactions, financials);
  // PR B2 (E3): payments whose amount is missing are left out of the balance shown and of what's been paid, so a balance typed
  // now is corrected (or opened) against a figure without them; once they're fixed the balance moves again by their amounts.
  const leftOut = debtEntriesLeftOut(debt.id, financials);

  // TODO 147 (AUDIT 2.4.195): an empty or unreadable box is no change. It read as 0 and paid the debt off. A typed 0 is 0.
  function typedBalance(): number | null {
    const n = parseAmount(balanceBox.typed ?? "");
    return n === null ? null : Math.max(0, n);
  }

  // What Save would write, field by field: undefined is no change. A box typed into and emptied keeps today's meaning: an
  // emptied APR or minimum is 0 (a missing one stays missing); an emptied Balance is no change.
  const nameNow = name.shown.trim();
  const typedApr = apr.typed === null ? null : parseAmount(apr.typed);
  const typedMin = min.typed === null ? null : parseAmount(min.typed);
  const aprNow = typedApr === null ? (debt.apr === null ? null : 0) : Math.max(0, typedApr);
  const minNow = typedMin ?? (debt.minPayment === null ? null : 0);
  const openedNow = opened.typed || undefined;
  const stated = typedBalance();
  const writes = {
    name: name.typed !== null && nameNow !== debt.name ? nameNow : undefined,
    apr: apr.typed !== null && aprNow !== debt.apr ? { v: aprNow } : undefined,
    min: min.typed !== null && minNow !== debt.minPayment ? { v: minNow } : undefined,
    opened: opened.typed !== null && openedNow !== (debt.openedDate || undefined) ? { v: openedNow } : undefined,
    balance: stated !== null && (balanceMissing || roundMoney(balance - stated) !== 0) ? stated : undefined,
  };
  const lines = {
    name: name.clash(writes.name !== undefined) ? elsewhere.text(debt.name) : null,
    apr: apr.clash(writes.apr !== undefined) ? elsewhere.percent(debt.apr) : null,
    min: min.clash(writes.min !== undefined) ? elsewhere.money(debt.minPayment, cur) : null,
    opened: opened.clash(writes.opened !== undefined) ? elsewhere.date(debt.openedDate) : null,
    balance: balanceBox.clash(writes.balance !== undefined) ? elsewhere.money(balanceMissing ? null : balance, cur) : null,
  };

  // Owner, 2026-12-09: Save waits while the opened date is half-typed ("Finish the date to save." under it).
  const [openedUnfinished, setOpenedUnfinished] = useState(false);

  function save() {
    if (openedUnfinished) return;
    if (!nameNow) return;
    if (Object.values(writes).every((w) => w === undefined)) { onClose(); return; } // nothing changed: nothing written, no edit time
    const own = {
      ...(writes.name !== undefined ? { name: writes.name } : {}),
      ...(writes.apr ? { apr: writes.apr.v } : {}),
      ...(writes.min ? { minPayment: writes.min.v } : {}),
      ...(writes.opened ? { openedDate: writes.opened.v } : {}),
    };
    // TODO 152 (owner, 2026-12-01): a debt whose balance is missing has no figure to correct. A balance typed for it becomes
    // its opening balance, with what's been paid to it added, so its balance is what was typed; no correction entry.
    const opening = balanceMissing && writes.balance !== undefined ? roundMoney(writes.balance + paidSoFar) : null;
    // A different Balance is a correction entry, in this same write; the debt's own openingBalance isn't edited. Mirrors
    // SetupScreen's commitEfBalance, but with the OPPOSITE sign: derivedDebtBalance SUBTRACTS from openingBalance
    // (derivedEfBalance ADDS contributions), so a correction here is `current - stated`, not `stated - current`.
    const correction = !balanceMissing && writes.balance !== undefined
      ? buildDebtAdjustmentTx(debt, roundMoney(balance - writes.balance), { stated: writes.balance, base: balance })
      : null;
    const record = { ...own, ...(opening === null ? {} : { openingBalance: opening, balance: opening }) };
    update({
      // The debt itself is written (and stamped) only when one of its own fields changed; a correction alone is an entry.
      ...(Object.keys(record).length > 0 ? { debts: financials.debts.map((d) => d.id !== debt.id ? d : edited({ ...d, ...record })) } : {}),
      ...(correction ? { transactions: [correction, ...financials.transactions] } : {}),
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
          <p id="edit-debt-title" className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.jade }}>{t("Edit debt")}</p>
          <button onClick={onClose} aria-label={t("Close")} className="text-lg leading-none" style={{ color: T.mute }}>✕</button>
        </div>

        <div className="space-y-2.5">
          <div>
            <Label htmlFor="edit-debt-name">{t("Name")}</Label>
            <FocusInput id="edit-debt-name" value={name.shown} onChange={(e) => name.set(e.target.value)} aria-describedby={describedBy(lines.name && elsewhereId("edit-debt-name"))} />
            <ElsewhereLine id={elsewhereId("edit-debt-name")} text={lines.name} />
          </div>
          {/* Owner, 2026-12-09: a row of narrow boxes says its lines full width under the row, each naming its field. */}
          <div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label htmlFor="edit-debt-balance">{t("Balance ({currency})", { currency: currencySign(debt.currency) })}</Label>
              <NumberInput
                id="edit-debt-balance"
                inputMode="decimal" min={0} step={1}
                className="w-full rounded-lg px-3 py-2 text-sm tabular-nums"
                style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none" }}
                value={balanceBox.shown}
                onChange={balanceBox.set}
                // Left empty, it shows the balance again: the placeholder would read as a 0 that Save doesn't write.
                onLeave={() => { if (balanceBox.typed !== null && typedBalance() === null) balanceBox.reset(); }}
                placeholder="0"
                aria-describedby={describedBy(balanceMissing ? "edit-debt-opening-line" : payoff.paidOff ? "edit-debt-paid-off" : null, leftOut.length > 0 ? "edit-debt-left-out" : null, lines.balance && elsewhereId("edit-debt-balance"))}
              />
            </div>
            <div>
              <Label htmlFor="edit-debt-apr">{t("APR (%)")}</Label>
              <NumberInput ring id="edit-debt-apr" inputMode="decimal" min={0} step={0.1} value={apr.shown} onChange={apr.set} placeholder="0" aria-describedby={describedBy(lines.apr && elsewhereId("edit-debt-apr"))} />
            </div>
            <div>
              <Label htmlFor="edit-debt-min">{t("Min/mo")}</Label>
              <MoneyInput id="edit-debt-min" value={min.shown} onChange={min.set} placeholder="0" max={moneyMaxFor(cur, lbpRateOf(financials), financials.rates)} describedBy={describedBy(lines.min && elsewhereId("edit-debt-min"))} />
            </div>
          </div>
          <ElsewhereLine id={elsewhereId("edit-debt-balance")} text={named(t("Balance"), lines.balance)} />
          <ElsewhereLine id={elsewhereId("edit-debt-apr")} text={named("APR", lines.apr)} />
          <ElsewhereLine id={elsewhereId("edit-debt-min")} text={named(t("Min/mo"), lines.min)} />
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
                ? t("The balance you type, plus the {amount} already paid, becomes this debt's opening balance. No correction entry is added.", { amount: fmtCur(paidSoFar, debt.currency) })
                : t("The balance you type becomes this debt's opening balance. No correction entry is added.")}
            </p>
          )}
          {payoff.paidOff && !balanceMissing && (
            <p id="edit-debt-paid-off" className="text-[11px] px-1" style={{ color: T.mute }}>
              {payoff.on
                ? t("Paid off on {date}. Type a balance only if you still owe something; it's saved as a correction.", { date: fmtDate(payoff.on) })
                : t("Paid off. Type a balance only if you still owe something; it's saved as a correction.")}
            </p>
          )}
          <div>
            <Label htmlFor="edit-debt-opened">{t("Opened date (when this debt started)")}</Label>
            <DateFieldDMY id="edit-debt-opened" value={opened.shown} onChange={opened.set} onTyping={opened.touch} onUnfinished={setOpenedUnfinished} describedBy={describedBy(lines.opened && elsewhereId("edit-debt-opened"))} />
            <ElsewhereLine id={elsewhereId("edit-debt-opened")} text={lines.opened} />
          </div>
        </div>

        <div className="flex gap-2 mt-5">
          <button onClick={save} disabled={overLimit(min.shown, moneyMaxFor(cur, lbpRateOf(financials), financials.rates)) /* TODO 152, PR C (M9) */ || openedUnfinished} className="flex-1 px-3 py-2 rounded-xl text-sm font-semibold hover:opacity-90 disabled:opacity-40 disabled:pointer-events-none" style={{ background: T.jade, color: T.ink }}>{t("Save")}</button>
          <button onClick={onClose} className="px-3 py-2 rounded-xl text-sm" style={{ color: T.mute }}>{t("Cancel")}</button>
        </div>
      </div>
    </div>
  );
}
