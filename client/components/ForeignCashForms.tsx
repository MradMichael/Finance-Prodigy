"use client";

// Foreign cash, model 2: the two forms the Currency screen's panel AND each
// trip card open (session 20, item 1: one set of form components, no copies).
// Every sentence here is one the owner has approved (sessions 15, 19 and 31).
//   - ExchangeForm: ONE Wants/Travel row for what was paid, naming the euros
//     received. Its trip defaults to the one whose dates hold the date, else
//     the next trip (decision 10); a trip card presets its own trip instead.
//   - SpendForm: a sheet entry; not counted in the budget. Its trip defaults
//     to the one holding the date; a trip card presets its own.
// A preset trip is only where the choice starts: the Trip field still changes.
// `idPrefix` keeps two forms' element ids apart (the Currency screen keeps
// "fx-ex" and "fx-sp"; a trip card passes its own).
import { useState } from "react";
import type { Currency, LocalFinancials, PaymentMethod, StoredCard } from "../lib/localData";
import { makeToUSDOn, moneyMaxFor, todayISO, saveCard as storeCard, lbpRateOf, ledgerCodes, cardUnpicked } from "../lib/localData";
import { useTheme } from "../contexts/ThemeContext";
import { Label, FocusInput, MoneyInput, DateFieldDMY, CurrencyToggle, PaymentMethodPicker } from "./form/Primitives";
import { buildExchange, buildLedgerExchange, buildForeignEntry, exchangeKind, exchangePaidCodes, fmtForeign, isValidForeignCode, sheet, sheetCodes } from "../lib/foreignCash";
import { suggestedTripId } from "../lib/trips";
import CategoryOptions from "./form/CategoryOptions";
import { parseAmount, amountMissing, isMissing, overLimit } from "../lib/amount";
import { inCurrency } from "../lib/figures";
import { t } from "../lib/words";

const usd = (n: number | null, digits = 2) => isMissing(n) ? amountMissing() : inCurrency(n, "USD", digits, digits);
const num = (s: string) => parseAmount(s) ?? 0; // every amount here must be over 0

interface FormProps {
  financials: LocalFinancials;
  onChange: (updated: LocalFinancials) => void;
  /** Called after a save, so the opener can close the form. */
  onDone: () => void;
  /** A trip card's own trip: the Trip field starts there (still changeable). */
  presetTripId?: string;
  idPrefix?: string;
}

/** The Trip field every foreign-cash form shares. */
export function TripSelect({ id, value, onPick, financials }: { id: string; value: string; onPick: (v: string) => void; financials: LocalFinancials }) {
  const T = useTheme();
  const trips = financials.trips ?? [];
  if (trips.length === 0) return null;
  return (
    <div>
      <Label htmlFor={id}>{t("Trip")}</Label>
      <select id={id} value={value} onChange={(e) => onPick(e.target.value)} className="w-full rounded-lg px-2 py-1.5 text-sm"
        style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text }}>
        <option value="">{t("No trip")}</option>
        {trips.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
    </div>
  );
}

/** Record an exchange: ONE Wants/Travel row for what was paid, naming the euros received. */
export function ExchangeForm({ financials, onChange, onDone, presetTripId, idPrefix = "fx-ex" }: FormProps) {
  const T = useTheme();
  const lbpRate = lbpRateOf(financials);
  const trips = financials.trips ?? [];
  const cards = financials.cards ?? [];
  const toUSD = makeToUSDOn(financials); // plan J (merged in session 23, bafa688): what the exchange cost, at its own day's rate

  const [exDate, setExDate] = useState(todayISO());
  const [payMethod, setPayMethod] = useState<PaymentMethod>("cash");
  const [cardId, setCardId] = useState<string | null>(null);
  const [payNote, setPayNote] = useState("");
  const [paid, setPaid] = useState("");
  const [paidCurrency, setPaidCurrency] = useState<Currency>("USD");
  const [code, setCode] = useState("EUR");
  const [received, setReceived] = useState("");
  const [tripPick, setTripPick] = useState<string | null>(presetTripId ?? null);
  const exTrip = tripPick ?? suggestedTripId(trips, exDate || todayISO(), { orNext: true }) ?? "";
  const [error, setError] = useState("");
  const codeUpper = code.trim().toUpperCase();
  // CUR-06 (owner, session 30): lira received is a two-currency transfer into a pool, not an exchange
  // row; paid in dollars. Its words were approved as drafted (merged in session 31).
  const lira = codeUpper === "LBP";
  // 9-N phase 5: CUR-06 generalised. Money changed into any of the person's currencies is the same
  // two-leg transfer; lira keeps its own words and is paid in dollars, as approved. Another currency's
  // words are drafted, waiting for the owner. Paid in any of the person's currencies but the one received.
  const ledger = ledgerCodes(financials);
  const kind = exchangeKind(ledger, codeUpper);
  const toLedger = kind === "ledger";
  const paidCodes = toLedger ? exchangePaidCodes(ledger, codeUpper) : ledger;
  const payIn = (paidCodes.includes(paidCurrency) ? paidCurrency : paidCodes[0]) as Currency;
  const paidMax = moneyMaxFor(payIn, lbpRate, financials.rates);
  const receivedMax = moneyMaxFor(toLedger ? codeUpper : "USD", lbpRate, financials.rates);
  const [toMethod, setToMethod] = useState<PaymentMethod>("cash");
  const [toCardId, setToCardId] = useState<string | null>(null);
  const [toNote, setToNote] = useState("");
  const toCard = toMethod === "card" && toCardId ? cards.find((c) => c.id === toCardId) : undefined;
  const toWhere = toMethod === "cash" ? t("cash") : toMethod === "card" ? (toCard?.label ?? t("a card")) : (toNote.trim() || t("another account"));
  const paidUSD = num(paid) > 0 ? toUSD(num(paid), payIn, exDate || todayISO()) : NaN;
  const got = paidUSD > 0 && num(received) > 0 && isValidForeignCode(codeUpper)
    ? { got: fmtForeign(num(received) / paidUSD, codeUpper), back: usd(paidUSD / num(received), 4), one: fmtForeign(1, codeUpper).replace(/[.,]00(?!\d)/, "") }
    : null;
  const ratePreview = got === null ? "" : payIn === "LBP" ? t("You got {got} per $1 ({back} per {one}), at this period's L£ rate.", got) : t("You got {got} per $1 ({back} per {one}).", got);

  function saveCard(type: StoredCard["type"], last4: string): StoredCard | null {
    const saved = storeCard(cards, type, last4);
    if (!saved) return null;
    if (saved.cards !== cards) onChange({ ...financials, cards: saved.cards });
    return saved.card;
  }

  function save() {
    if (kind === null) { setError(t("Use a three-letter currency code other than USD, like EUR, or LBP for lira.")); return; }
    if (!(num(paid) > 0) || !(num(received) > 0)) { setError(t("Enter both amounts.")); return; }
    const card = payMethod === "card" && cardId ? cards.find((c) => c.id === cardId) : undefined;
    if (toLedger) {
      const rows = buildLedgerExchange({
        date: exDate || todayISO(), paid: num(paid), paidCurrency: payIn,
        from: { paymentMethod: payMethod, ...(card ? { cardId: card.id, cardLabel: card.label } : {}) },
        received: num(received), receivedCurrency: codeUpper as Currency,
        to: { paymentMethod: toMethod, ...(toCard ? { cardId: toCard.id, cardLabel: toCard.label } : {}) },
      }, lbpRate);
      onChange({ ...financials, transactions: [...financials.transactions, ...rows] });
      onDone();
      return;
    }
    const row = buildExchange({
      date: exDate || todayISO(), paid: num(paid), paidCurrency: payIn,
      from: { paymentMethod: payMethod, ...(card ? { cardId: card.id, cardLabel: card.label } : {}) },
      code: codeUpper, received: num(received), description: `Exchange to ${codeUpper}`, ...(exTrip ? { tripId: exTrip } : {}),
    }, lbpRate);
    onChange({ ...financials, transactions: [...financials.transactions, row] });
    onDone();
  }

  return (
    <form aria-label={t("Record an exchange")} className="space-y-2.5" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div>
        <Label htmlFor={`${idPrefix}-date`}>{t("Date")}</Label>
        <DateFieldDMY id={`${idPrefix}-date`} value={exDate} onChange={setExDate} />
      </div>
      <PaymentMethodPicker value={payMethod} onChange={setPayMethod} cardId={cardId} onCardIdChange={setCardId}
        otherNote={payNote} onOtherNoteChange={setPayNote} cards={cards} onSaveCard={saveCard} />
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label htmlFor={`${idPrefix}-paid`}>{t("Amount paid")}</Label>
          <MoneyInput id={`${idPrefix}-paid`} value={paid} onChange={setPaid} placeholder="0" max={paidMax} />
        </div>
        {!lira && <div className="flex items-end"><CurrencyToggle value={payIn} onChange={setPaidCurrency} codes={paidCodes} /></div>}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label htmlFor={`${idPrefix}-code`}>{t("Currency received")}</Label>
          <FocusInput id={`${idPrefix}-code`} value={code} onChange={(e) => setCode(e.target.value)} maxLength={3} autoComplete="off" />
        </div>
        <div>
          <Label htmlFor={`${idPrefix}-received`}>{t("Amount received")}</Label>
          <MoneyInput id={`${idPrefix}-received`} value={received} onChange={setReceived} placeholder="0" max={receivedMax} />
        </div>
      </div>
      {toLedger && (
        <PaymentMethodPicker label={t("Received into")} value={toMethod} onChange={setToMethod} cardId={toCardId} onCardIdChange={setToCardId}
          otherNote={toNote} onOtherNoteChange={setToNote} cards={cards} onSaveCard={saveCard} />
      )}
      {!toLedger && <TripSelect id={`${idPrefix}-trip`} value={exTrip} onPick={setTripPick} financials={financials} />}
      {!toLedger && ratePreview && <p className="text-[11px]" style={{ color: T.text }}>{ratePreview}</p>}
      {!toLedger && paidUSD > 0 && <p className="text-[11px]" style={{ color: T.text }}>{t("Counts as Travel spending of {amount}.", { amount: usd(paidUSD) })}</p>}
      {toLedger && paidUSD > 0 && <p className="text-[11px]" style={{ color: T.text }}>{t("Moves {amount} into {currency} {where}. Not counted as spending.", { amount: usd(paidUSD), currency: lira ? t("lira") : codeUpper, where: toWhere })}</p>}
      <div role="status">{error && <p className="text-[11px]" style={{ color: T.coral }}>{error}</p>}</div>
      <button type="submit" disabled={cardUnpicked(cards, payMethod, cardId) || (toLedger && cardUnpicked(cards, toMethod, toCardId)) || overLimit(paid, paidMax) || overLimit(received, receivedMax) /* TODO 152, PR C (M9) */} className="w-full py-2 rounded-xl text-sm font-semibold disabled:opacity-40 disabled:pointer-events-none" style={{ background: T.jade, color: T.ink }}>{t("Save exchange")}</button>
    </form>
  );
}

/** Spend from foreign cash: a sheet entry, not counted in the budget. Renders nothing with no sheet yet. */
export function SpendForm({ financials, onChange, onDone, presetTripId, idPrefix = "fx-sp" }: FormProps) {
  const T = useTheme();
  const lbpRate = lbpRateOf(financials);
  const trips = financials.trips ?? [];
  const codes = sheetCodes(financials);
  const field = { background: T.ink, border: `1px solid ${T.line}`, color: T.text };

  const [spCode, setSpCode] = useState("");
  const spendCode = spCode || codes[0] || "";
  const [spDate, setSpDate] = useState(todayISO());
  const [spAmount, setSpAmount] = useState("");
  const [spCategory, setSpCategory] = useState("");
  const [spDesc, setSpDesc] = useState("");
  const [tripPick, setTripPick] = useState<string | null>(presetTripId ?? null);
  const spTrip = tripPick ?? suggestedTripId(trips, spDate || todayISO()) ?? "";
  const [error, setError] = useState("");
  const after = spendCode && num(spAmount) > 0 ? sheet(financials, spendCode, { through: spDate || todayISO() }).balance - num(spAmount) : 0;

  function save() {
    if (!(num(spAmount) > 0) || !spDesc.trim()) { setError(t("Enter the amount and a description.")); return; }
    const entry = buildForeignEntry({
      kind: "spend", code: spendCode, amount: num(spAmount), date: spDate || todayISO(), description: spDesc.trim(),
      ...(spCategory ? { category: spCategory } : {}), ...(spTrip ? { tripId: spTrip } : {}),
    });
    onChange({ ...financials, foreignEntries: [...(financials.foreignEntries ?? []), entry] });
    onDone();
  }

  if (!spendCode) return null;
  return (
    <form aria-label={t("Spend from foreign cash")} className="space-y-2.5" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <Label htmlFor={`${idPrefix}-code`}>{t("Currency")}</Label>
          <select id={`${idPrefix}-code`} value={spendCode} onChange={(e) => setSpCode(e.target.value)} className="w-full rounded-lg px-2 py-1.5 text-sm" style={field}>
            {codes.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <Label htmlFor={`${idPrefix}-date`}>{t("Date")}</Label>
          <DateFieldDMY id={`${idPrefix}-date`} value={spDate} onChange={setSpDate} />
        </div>
      </div>
      <div>
        <Label htmlFor={`${idPrefix}-amount`}>{t("Amount")}</Label>
        <MoneyInput id={`${idPrefix}-amount`} value={spAmount} onChange={setSpAmount} placeholder="0" max={moneyMaxFor("USD", lbpRate)} />
      </div>
      <div>
        <Label htmlFor={`${idPrefix}-desc`}>{t("Description")}</Label>
        <FocusInput id={`${idPrefix}-desc`} value={spDesc} onChange={(e) => setSpDesc(e.target.value)} />
      </div>
      <select value={spCategory} onChange={(e) => setSpCategory(e.target.value)} aria-label={t("Category")}
        className="w-full rounded-lg px-2 py-1.5 text-[11px]" style={field}>
        <option value="">{t("No category")}</option>
        <CategoryOptions customCategories={financials.customCategories} />
      </select>
      <TripSelect id={`${idPrefix}-trip`} value={spTrip} onPick={setTripPick} financials={financials} />
      <p className="text-[11px]" style={{ color: T.mute }}>{t("Not counted in your budget: the exchange already was.")}</p>
      {after < 0 && <p className="text-[11px]" style={{ color: T.brass }}>{t("That's {amount} more than this cash held on that date.", { amount: fmtForeign(-after, spendCode) })}</p>}
      <div role="status">{error && <p className="text-[11px]" style={{ color: T.coral }}>{error}</p>}</div>
      <button type="submit" disabled={overLimit(spAmount, moneyMaxFor("USD", lbpRate)) /* TODO 152, PR C (M9) */} className="w-full py-2 rounded-xl text-sm font-semibold disabled:opacity-40 disabled:pointer-events-none" style={{ background: T.jade, color: T.ink }}>{t("Save spend")}</button>
    </form>
  );
}
