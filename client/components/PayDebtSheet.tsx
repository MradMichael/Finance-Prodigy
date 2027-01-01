"use client";

import { useState, useRef } from "react";
import { useDialogFocus } from "./useDialogFocus";
import { useDismiss } from "./useDismiss";
import type { LocalFinancials, StoredDebt, PaymentMethod, StoredCard } from "../lib/localData";
import { buildDebtPaymentTx, derivedDebtBalance, derivedEfBalance, roundMoney, moneyMaxFor, todayISO, toUSDOn, saveCard as storeCard, cardRef, lbpRateOf, cardUnpicked } from "../lib/localData";
import { useTheme } from "../contexts/ThemeContext";
import { Label, MoneyInput, DateFieldDMY, PaymentMethodPicker } from "./form/Primitives";
import { fmtCur } from "./screens/shared";
import CategoryOptions from "./form/CategoryOptions";
import { parseAmount, overLimit } from "../lib/amount";
import { debtEntriesLeftOut, safetyNetEntriesLeftOut } from "../lib/missingEntries";
import { CARD_BILL_TEXT, looksLikeCard } from "../lib/cardBill";
import { NotCountedLine } from "./MissingLines";
import { t } from "../lib/words";

type Bucket = "NEEDS" | "WANTS" | "SAVINGS" | "TRANSFER";
const BUCKET_META: { value: Bucket; label: string; icon: string }[] = [
  { value: "NEEDS",   get label() { return t("Needs"); },   icon: "🏠" },
  { value: "WANTS",   get label() { return t("Wants"); },   icon: "✨" },
  { value: "SAVINGS", get label() { return t("Savings"); }, icon: "💰" },
  { value: "TRANSFER", get label() { return CARD_BILL_TEXT.type; }, icon: "🧾" }, // docs/plans/four-from-the-audit.md, 1
];

/**
 * Shared "record a payment" surface for a debt -- previously only reachable
 * from InputPanel's Manage tab; DebtsScreen (where a user is actually
 * looking at what they owe) had no way to pay from it at all (usability
 * backlog, 2026-08-29). Ported from InputPanel's former inline payment form
 * and recordDebtPayment, verbatim -- same builder. (DI-01, session 30: a payment no longer
 * stamps the debt; "paid off" is derived from its balance, debtPayoff.)
 */
export default function PayDebtSheet({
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
  const cards = financials.cards ?? [];
  function saveCard(type: StoredCard["type"], last4: string): StoredCard | null {
    // Plan H 5c: the shared saveCard; the same card typed twice is reused.
    const saved = storeCard(cards, type, last4);
    if (!saved) return null;
    if (saved.cards !== cards) update({ cards: saved.cards });
    return saved.card;
  }

  const [amt,        setAmt]        = useState("");
  // A debt that's a card starts with none picked: its bill is spending or not, depending on what was logged.
  const isCard = looksLikeCard(debt.name);
  const [bucket,     setBucket]     = useState<Bucket | null>(isCard ? null : "NEEDS");
  const [category,   setCategory]   = useState("");
  const [fromEF,     setFromEF]     = useState(false);
  const [efAmt,      setEfAmt]      = useState("");
  const [method,     setMethod]     = useState<PaymentMethod>("cash");
  const [cardId,     setCardId]     = useState<string | null>(null);
  const [otherNote,  setOtherNote]  = useState("");
  const [date,       setDate]       = useState(todayISO());

  const balance = derivedDebtBalance(debt, financials.transactions, financials);
  const efBalance = derivedEfBalance(financials);

  function save() {
    const amount = parseAmount(amt);
    if (!amount || amount <= 0 || !bucket) return;
    const lbpRate = lbpRateOf(financials);
    const { cardId: resolvedCardId, cardLabel: resolvedCardLabel } = cardRef(cards, method, cardId);
    // Blank efAmt means "the full payment amount," same partial-amount
    // convention the main transaction form's own EF field uses. A debt
    // payment only ever DRAWS from EF, never contributes to it.
    const efAmtRaw = fromEF ? parseAmount(efAmt) ?? amount : null;
    // 2.4.72: was an inline `efAmtRaw / lbpRate`; toUSDShared guards a 0/negative/NaN rate.
    // Plan J: at the payment's own day's rate (rateOn, guarded too).
    const efAmountUSD = efAmtRaw != null ? roundMoney(-(toUSDOn(financials, efAmtRaw, debt.currency, date || todayISO()) ?? 0)) : undefined;
    const tx = buildDebtPaymentTx(debt, amount, bucket, lbpRate, {
      category: bucket === "TRANSFER" ? undefined : category || undefined,
      efAmount: efAmountUSD,
      paymentMethod: method,
      cardId: resolvedCardId, cardLabel: resolvedCardLabel,
      paymentNote: method === "other" && otherNote.trim() ? otherNote.trim() : undefined,
      date: date || todayISO(),
    });
    update({ transactions: [tx, ...financials.transactions] });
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
        aria-labelledby="pay-debt-title"
        className="w-full max-w-sm rounded-2xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto"
        style={{ background: T.panel, border: `1px solid ${T.line}` }}
      >
        <div className="flex items-center justify-between mb-1">
          <p id="pay-debt-title" className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.jade }}>{t("Record a payment")}</p>
          <button onClick={onClose} aria-label={t("Close")} className="text-lg leading-none" style={{ color: T.mute }}>✕</button>
        </div>
        <p className="text-sm mb-4" style={{ color: T.text }}>{t("{name} · {amount} owed", { name: debt.name, amount: fmtCur(balance, debt.currency) })}</p>
        {/* PR B2: the payments left out of what's owed. */}
        <NotCountedLine names={debtEntriesLeftOut(debt.id, financials)} className="text-[11px] -mt-3 mb-4" />

        <div className="space-y-2.5">
          <div>
            <Label htmlFor="pay-debt-amount">{t("Amount")}</Label>
            <MoneyInput id="pay-debt-amount" value={amt} onChange={setAmt} placeholder={t("Payment amount")} max={moneyMaxFor(debt.currency, lbpRateOf(financials), financials.rates)} />
          </div>
          <div>
            <Label htmlFor="pay-debt-date">{t("Date paid")}</Label>
            <DateFieldDMY id="pay-debt-date" value={date} onChange={setDate} />
          </div>
          <div>
            <Label>{t("Type")}</Label>
            {/* Owner's explicit instruction: never default this -- a minimum
                payment is a Need, a voluntary overpayment is closer to
                Savings, and guessing wrong silently skews budget pace. */}
            {isCard && <p className="text-[11px] mb-1.5" style={{ color: T.mute }}>{CARD_BILL_TEXT.forDebt}</p>}
            <div className="grid grid-cols-3 gap-1.5">
              {BUCKET_META.map((b) => (
                <button key={b.value} onClick={() => setBucket(b.value)}
                  aria-pressed={bucket === b.value}
                  className={`py-1.5 rounded-lg text-[10px] font-medium transition-all${b.value === "TRANSFER" ? " col-span-3" : ""}`}
                  style={{ background: bucket === b.value ? T.jade + "22" : T.panelSoft, border: `1px solid ${bucket === b.value ? T.jade : T.line}`, color: bucket === b.value ? T.jade : T.mute }}>
                  {b.icon} {b.label}
                </button>
              ))}
            </div>
            <p className="text-[10px] mt-1" style={{ color: T.mute }}>
              {bucket === "TRANSFER"
                ? CARD_BILL_TEXT.about
                : <span>{t("Affects your budget pace, not this debt's balance — a minimum payment is usually a Need, extra above that is closer to Savings.")}</span>}
            </p>
            {bucket === null && (parseAmount(amt) ?? 0) > 0 && (
              <p role="status" className="text-[11px] mt-1 font-medium" style={{ color: T.brass }}>{t("Pick a type for this payment.")}</p>
            )}
          </div>
          {bucket !== "TRANSFER" && <div>
            <Label htmlFor="pay-debt-category">{t("Category")}</Label>
            <select
              id="pay-debt-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg px-2 py-1.5 text-[10px]"
              style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}
            >
              <option value="">{t("No category")}</option>
              <CategoryOptions customCategories={financials.customCategories} />
            </select>
          </div>}
          {/* Pay-from-EF only -- a debt payment only ever draws from the
              safety net, never contributes to it. */}
          {efBalance > 0 && (
            <>
              <button
                onClick={() => setFromEF((v) => !v)}
                className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-start transition-all"
                style={{ background: fromEF ? T.coral + "18" : T.panelSoft, border: `1px solid ${fromEF ? T.coral : T.line}` }}
              >
                <p className="text-[10px] font-medium" style={{ color: fromEF ? T.coral : T.text }}>{t("Pay this from Safety net")}</p>
                <span className="text-sm">{fromEF ? "✓" : "○"}</span>
              </button>
              {/* PR B2: what the safety net's figure leaves out. */}
              <NotCountedLine names={safetyNetEntriesLeftOut(financials)} className="text-[10px] px-1" />
              {fromEF && (
                <MoneyInput value={efAmt} onChange={setEfAmt} placeholder={t("Full amount ({amount})", { amount: amt || "0" })} max={moneyMaxFor(debt.currency, lbpRateOf(financials), financials.rates)} />
              )}
            </>
          )}
          <PaymentMethodPicker
            value={method}
            onChange={setMethod}
            cardId={cardId}
            onCardIdChange={setCardId}
            otherNote={otherNote}
            onOtherNoteChange={setOtherNote}
            cards={cards}
            onSaveCard={saveCard}
          />
          <p className="text-[10px]" style={{ color: T.mute }}>
            {t("Balance after: {amount}", { amount: fmtCur(Math.max(0, balance - (parseAmount(amt) ?? 0)), debt.currency) })}
            {(parseAmount(amt) ?? 0) >= balance && balance > 0 && (
              <span style={{ color: T.jade }}>{t(", fully paid off 🏁")}</span>
            )}
          </p>
        </div>

        <div className="flex gap-2 mt-5">
          <button onClick={save} disabled={bucket === null || cardUnpicked(cards, method, cardId) || overLimit(amt, moneyMaxFor(debt.currency, lbpRateOf(financials), financials.rates)) || (fromEF && overLimit(efAmt, moneyMaxFor(debt.currency, lbpRateOf(financials), financials.rates))) /* TODO 152, PR C (M9) */} className="flex-1 px-3 py-2 rounded-xl text-sm font-semibold hover:opacity-90 disabled:opacity-40 disabled:pointer-events-none" style={{ background: T.jade, color: T.ink }}>{t("Save")}</button>
          <button onClick={onClose} className="px-3 py-2 rounded-xl text-sm" style={{ color: T.mute }}>{t("Cancel")}</button>
        </div>
      </div>
    </div>
  );
}
