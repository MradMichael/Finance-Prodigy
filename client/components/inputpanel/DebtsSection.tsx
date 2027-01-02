"use client";

// InputPanel split, S8 (session 55): My Finances' Debts section, moved here line for line. The section's header
// (title and count) stays in InputPanel; a closed section doesn't build this at all.
import { useState } from "react";
import type { LocalFinancials, Currency, PaymentMethod } from "../../lib/localData";
import { deleteItem, kept30Days } from "../../lib/recentlyDeleted";
import { lbpRateOf, edited, moneyMaxFor, debtPayoff, derivedDebtBalance, fmtDate, todayISO, buildNewDebt, buildLoanReceiptTx, hasLoanReceipt, ledgerCodes } from "../../lib/localData";
import { looksLikeMistypedIn } from "../../lib/entryGuards";
import type { LbpAbout } from "../LbpMistypeDialog";
import { useTheme } from "../../contexts/ThemeContext";
import { fmtCur, currencySign } from "../screens/shared";
import { Label, FocusInput, MoneyInput, NumberInput, PrimaryBtn, CurrencyToggle, DateFieldDMY } from "../form/Primitives";
import { parseAmount, amountMissing, overLimit } from "../../lib/amount";
import { missingEdit, debtBalanceMissing, debtTermsMissing } from "../../lib/missing";
import { debtEntriesLeftOut } from "../../lib/missingEntries";
import { MissingRowLine, NotCountedLine } from "../MissingLines";
import { percent } from "../../lib/figures";
import { t } from "../../lib/words";

/** Debts: its form's state. InputPanel calls this, so the state lives there and what is typed survives closing the section, as before the move. */
export function useDebtForm() {
  // Debt form
  const [dName,    setDName]    = useState("");
  const [dBalance, setDBalance] = useState("");
  const [dApr,     setDApr]     = useState("");
  const [dMin,     setDMin]     = useState("");
  const [dCurrency, setDCurrency] = useState<Currency>("USD");
  // Debt payment lives in the shared PayDebtSheet (page.tsx).
  // Debt editing itself now lives in the shared EditDebtSheet (page.tsx) --
  // see the "usability backlog" comment there. dOpenedDate below is the New
  // Debt form's own field, unrelated to editing an existing one.
  const [dOpenedDate,      setDOpenedDate]      = useState("");
  // Session 69 (step B): "Money received into (optional)": "" (Not recorded), "cash", or "card:<id>".
  const [dReceivedInto, setDReceivedInto] = useState("");
  return { dName, setDName, dBalance, setDBalance, dApr, setDApr, dMin, setDMin, dCurrency, setDCurrency, dOpenedDate, setDOpenedDate, dReceivedInto, setDReceivedInto };
}

export default function DebtsSection({ financials, update, lbpRate, onEdit, onPay, form, setLbpConfirm }: {
  financials: LocalFinancials;
  update: (patch: Partial<LocalFinancials>) => void;
  lbpRate: number;
  onEdit: (kind: "debt", id: string) => void;
  onPay: (debtId: string) => void;
  form: ReturnType<typeof useDebtForm>;
  /** Session 69 (step B): the panel's lira check, asked when the money received goes into a pool. */
  setLbpConfirm: (v: { amount: number; proceed: () => void; about?: LbpAbout; currency?: string } | null) => void;
}) {
  const T = useTheme();
  const { dName, setDName, dBalance, setDBalance, dApr, setDApr, dMin, setDMin, dCurrency, setDCurrency, dOpenedDate, setDOpenedDate, dReceivedInto, setDReceivedInto } = form;

  // Session 68's plan, step B (owner approved, session 69): where the money borrowed arrived, if the person says.
  // Cash or a saved card; anything else (Not recorded, a card since removed) records no money received.
  const cards = financials.cards ?? [];
  const receivedCard = dReceivedInto.startsWith("card:") ? cards.find((c) => c.id === dReceivedInto.slice(5)) : undefined;
  const pool: { paymentMethod: PaymentMethod; cardId?: string; cardLabel?: string; label: string } | null =
    dReceivedInto === "cash" ? { paymentMethod: "cash", label: t("Cash") }
    : receivedCard ? { paymentMethod: "card", cardId: receivedCard.id, cardLabel: receivedCard.label, label: receivedCard.label }
    : null;
  const typed = parseAmount(dBalance);
  const typedBalance = typed ?? 0;
  // The opened date if one is typed and it isn't in the future; otherwise today.
  const receiptDate = dOpenedDate && dOpenedDate <= todayISO() ? dOpenedDate : todayISO();

  function addDebt() {
    if (!dName.trim() || typed === null) return;
    const balance = typed;
    // With a pool picked, a mistyped lira balance would also land in Cash or the card: the lira check asks first.
    if (pool && looksLikeMistypedIn(financials, balance, dCurrency)) { setLbpConfirm({ amount: balance, about: "debt", currency: dCurrency, proceed: () => commitDebt(balance) }); return; } // 9-N phase 4b: any currency
    commitDebt(balance);
  }

  function commitDebt(balance: number) {
    // Session 69 (step C): built by buildNewDebt, shared with the entry form's "A new debt". Same fields as before.
    const debt = buildNewDebt({
      name: dName.trim(), balance,
      apr: Math.max(0, parseAmount(dApr) ?? 0),
      minPayment: parseAmount(dMin) ?? 0,
      currency: dCurrency, openedDate: dOpenedDate || undefined,
    }, lbpRateOf(financials));
    // The debt and the money received in ONE update: one save, one sync push.
    const receipt = pool && balance > 0 ? buildLoanReceiptTx(debt, pool, lbpRateOf(financials), receiptDate) : null;
    update({ debts: [...financials.debts, edited(debt)], ...(receipt ? { transactions: [receipt, ...financials.transactions] } : {}) });
    setDName(""); setDBalance(""); setDApr(""); setDMin(""); setDOpenedDate(""); setDCurrency("USD"); setDReceivedInto("");
  }

  return (
    <>
      {financials.debts.map((d) => {
        // Phase 2.6.3a: derived once per row from openingBalance + the
        // linked transaction ledger, not read from the stored `balance`
        // field.
        const balanceMissing = debtBalanceMissing(d); // TODO 152, PR B: never shown as $0 or paid off, and nothing to pay
        const balance = balanceMissing ? null : derivedDebtBalance(d, financials.transactions, financials);
        const payoff = debtPayoff(d, financials.transactions, financials); // DI-01 (session 30): from the balance, not a stored flag
        return (
          <div key={d.id}>
            <div
              className="rounded-xl px-3 py-2.5 group"
              style={{
                background: T.panelSoft,
                borderInlineStart: `3px solid ${payoff.paidOff ? T.jade : T.coral}`,
                // TODO 161 (owner, 2026-12-07): no opacity (its muted lines fell under 4.5:1); a paid-off debt looks done
                // through its "Paid off" chip and muted text at full strength.
              }}
            >
                <div className="flex items-start justify-between">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm flex items-center gap-1.5 min-w-0" style={{ color: payoff.paidOff ? T.mute : T.text }}>
                      <span className="truncate">{d.name}</span>
                      {payoff.paidOff && (
                        <span className="flex-shrink-0 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full" style={{ background: T.jade + "22", color: T.jade }}>{t("Paid off")}</span>
                      )}
                    </p>
                    <p className="text-[10px] tabular-nums mt-0.5" style={{ color: T.mute }}>
                      {fmtCur(balance, d.currency)} · {d.apr === null ? t("APR: {note}", { note: amountMissing() }) : t("{percent} APR", { percent: percent(d.apr) })} · {d.minPayment === null ? t("minimum: {note}", { note: amountMissing() }) : t("min {amount}/mo", { amount: fmtCur(d.minPayment, d.currency) })}
                    </p>
                    {(balanceMissing || debtTermsMissing(d)) && <MissingRowLine text={missingEdit()} className="text-[10px] mt-0.5" />}
                    {/* PR B2: the payments left out of this debt's balance (none named for a debt whose balance is missing: it's named itself). */}
                    {!balanceMissing && <NotCountedLine names={debtEntriesLeftOut(d.id, financials)} className="text-[10px] mt-0.5" />}
                    {(d.openedDate || d.createdAt || payoff.on) && (
                      <p className="text-[9px] mt-1" style={{ color: T.mute }}>
                        {d.openedDate && <span>{t("Opened {date}", { date: fmtDate(d.openedDate) })}</span>}
                        {d.openedDate && d.createdAt && <span> · </span>}
                        {d.createdAt && <span>{t("Added {date}", { date: fmtDate(d.createdAt) })}</span>}
                        {payoff.on && <span style={{ color: T.jade }}> · {t("Paid {date}", { date: fmtDate(payoff.on) })}</span>}
                      </p>
                    )}
                  </div>
                  {/* TODO 160 took the 70% off this group ("pay" fell under 4.5:1 at rest); TODO 161 (owner, 2026-12-07): ✎ and ✕ are muted, not dimmed. */}
                  <div className="flex items-center gap-1.5 flex-shrink-0 ms-2">
                    <button
                      onClick={() => onEdit("debt", d.id)}
                      aria-label={t("Edit debt")}
                      className="text-[10px] px-1.5 py-0.5 rounded transition-all glyph-hover"
                      style={{ color: T.mute, border: `1px solid ${T.brass}40` }}
                    >✎</button>
                    {!payoff.paidOff && !balanceMissing && (
                      <button
                        onClick={() => onPay(d.id)}
                        aria-label={t("Record a payment")}
                        className="text-[10px] px-1.5 py-0.5 rounded transition-all"
                        style={{ color: T.jade, border: `1px solid ${T.jade}40` }}
                      >{t("pay")}</button>
                    )}
                    <button
                      onClick={() => { if (confirm(hasLoanReceipt(d.id, financials.transactions) ? `${t("Delete this debt? The money you received for it stays in your entries.")} ${kept30Days()}` : `${t("Delete this debt?")} ${kept30Days()}`)) update(deleteItem(financials, "debts", d.id)); }}
                      aria-label={t("Delete debt")}
                      className="text-xs glyph-hover"
                      style={{ color: T.mute }}
                    >✕</button>
                  </div>
                </div>
              </div>
          </div>
        );
      })}

      <div
        className="rounded-xl p-4 space-y-3"
        style={{ background: T.ink, border: `1px solid ${T.line}` }}
      >
        <p className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.coral }}>
          {t("New debt")}
        </p>
        <div>
          <Label htmlFor="new-debt-name">{t("Name")}</Label>
          <FocusInput id="new-debt-name" value={dName} onChange={(e) => setDName(e.target.value)} placeholder={t("Credit card, car loan…")} />
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div>
            <Label htmlFor="new-debt-balance">{t("Balance ({currency})", { currency: currencySign(dCurrency) })}</Label>
            <MoneyInput id="new-debt-balance" value={dBalance} onChange={setDBalance} placeholder="0" max={moneyMaxFor(dCurrency, lbpRate, financials.rates)} />
          </div>
          <div>
            <Label htmlFor="new-debt-apr">{t("APR (%)")}</Label>
            <NumberInput ring id="new-debt-apr" inputMode="decimal" min={0} step={0.1} value={dApr} onChange={setDApr} placeholder="20" />
          </div>
          <div>
            <Label htmlFor="new-debt-min">{t("Min/mo")}</Label>
            <MoneyInput id="new-debt-min" value={dMin} onChange={setDMin} placeholder="25" max={moneyMaxFor(dCurrency, lbpRate, financials.rates)} />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <Label htmlFor="new-debt-opened">{t("Opened date (optional: when this debt started)")}</Label>
            <DateFieldDMY id="new-debt-opened" value={dOpenedDate} onChange={setDOpenedDate} />
          </div>
          <div>
            <Label>{t("Currency")}</Label>
            <CurrencyToggle value={dCurrency} onChange={setDCurrency} codes={ledgerCodes(financials)} />
          </div>
        </div>
        <div>
          <Label htmlFor="new-debt-received">{t("Money received into (optional)")}</Label>
          <select
            id="new-debt-received"
            value={dReceivedInto}
            onChange={(e) => setDReceivedInto(e.target.value)}
            aria-describedby={pool && typedBalance > 0 ? "new-debt-received-line" : undefined}
            className="w-full rounded-xl px-3 py-2.5 text-sm"
            style={{ background: T.panelSoft, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}
          >
            <option value="">{t("Not recorded")}</option>
            <option value="cash">{t("Cash")}</option>
            {cards.map((c) => <option key={c.id} value={`card:${c.id}`}>{c.label}</option>)}
          </select>
          {pool && typedBalance > 0 && (
            <p id="new-debt-received-line" className="text-[11px] mt-1.5 px-1" style={{ color: T.mute }}>
              {t("Adds {amount} to {place} on {date}. Not counted as income.", { amount: fmtCur(typedBalance, dCurrency), place: pool.label, date: fmtDate(receiptDate) })}
            </p>
          )}
        </div>
        <PrimaryBtn onClick={addDebt} color={T.coral} disabled={!dName.trim() || typed === null || overLimit(dBalance, moneyMaxFor(dCurrency, lbpRate, financials.rates)) || overLimit(dMin, moneyMaxFor(dCurrency, lbpRate, financials.rates))}>{t("+ Add debt")}</PrimaryBtn>
      </div>
    </>
  );
}
