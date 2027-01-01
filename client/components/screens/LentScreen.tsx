"use client";

// Money you lent (owner, 21 Dec 2026: "Build everything till the end"; plan docs/plans/money-lent.md).
// Who owes you, how much, since when, and what they've paid back. A record of its own: it logs no entry, so cash,
// cards, income and spending don't change. Every sentence here is a draft for the owner's word.
import { useEffect, useState } from "react";
import type { LocalFinancials, Currency } from "../../lib/localData";
import { kept30Days } from "../../lib/recentlyDeleted";
import { lbpRateOf, makeToUSDLive, moneyMaxFor, isoLocalDay, ledgerCodes } from "../../lib/localData";
import { buildLent, addLent, lentOwed, lentRepaid, lentStatus, addRepayment, closeLent, reopenLent, deleteLent, lentTotals, type StoredLent } from "../../lib/lent";
import { parseAmount, overLimit } from "../../lib/amount";
import { missingReadd } from "../../lib/missing";
import { lentReminderText, whatsappLink } from "../../lib/lentReminder";
import { useTheme } from "../../contexts/ThemeContext";
import { SERIF, money, fmtCur } from "./shared";
import { Label, FocusInput, MoneyInput, PrimaryBtn, CurrencyToggle, DateFieldDMY } from "../form/Primitives";
import { MissingRowLine, NotCountedLine } from "../MissingLines";
import { t, tn } from "../../lib/words";

const DAY_MS = 86_400_000;
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const daysSince = (iso: string, today: string) => Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${iso}T00:00:00Z`)) / DAY_MS));
const days = (n: number) => (n === 0 ? t("today") : tn(n, "{n} day ago", "{n} days ago"));

const REFUSED: Record<"not_found" | "not_positive" | "more_than_owed", string> = {
  get not_found() { return t("This loan isn't here any more."); },
  get not_positive() { return t("Type an amount above zero."); },
  get more_than_owed() { return t("That's more than what's still owed."); },
};

function LoanRow({ l, today, max, onPay, onClose, onReopen, onDelete }: {
  l: StoredLent; today: string;
  /** The most one repayment can be, in the loan's currency. */
  max: number;
  onPay: (amount: number, date: string) => string | null;
  onClose: () => void; onReopen: () => void; onDelete: () => void;
}) {
  const T = useTheme();
  const [paying, setPaying] = useState(false);
  const [amt, setAmt] = useState("");
  const [date, setDate] = useState(today);
  const [refused, setRefused] = useState<string | null>(null);
  const [reminder, setReminder] = useState<string | null>(null);
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  useEffect(() => {
    if (copied !== "yes") return;
    const t = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  async function copy(words: string) {
    // No clipboard at all (an old browser, or a page not on https) throws here too.
    try { await navigator.clipboard.writeText(words); setCopied("yes"); } catch { setCopied("failed"); }
  }
  const shutPaying = () => { setPaying(false); setAmt(""); setDate(today); setRefused(null); };
  const status = lentStatus(l);
  const owed = lentOwed(l);
  const repaid = lentRepaid(l);
  const pct = owed === null || !l.amount ? 0 : Math.min(100, Math.round((repaid / l.amount) * 100));

  return (
    <li aria-label={l.person} className="rounded-2xl px-4 py-3.5 space-y-2" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm" style={{ color: status === "open" ? T.text : T.mute }}>
            {l.person}
            {status === "paid_back" && <span className="ms-1.5 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full" style={{ background: T.jade + "22", color: T.jade }}>{t("Paid back")}</span>}
            {status === "closed" && <span className="ms-1.5 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full" style={{ border: `1px solid ${T.mute}`, color: T.mute }}>{t("Closed")}</span>}
          </p>
          <p className="text-xs mt-1" style={{ color: T.mute }}>{t("Lent on {date}, {ago}", { date: dmy(l.date), ago: days(daysSince(l.date, today)) })}{l.note ? ` · ${l.note}` : ""}</p>
        </div>
        {owed === null ? <MissingRowLine text={missingReadd()} className="text-xs" /> : (
          <p className="text-sm tabular-nums text-end" style={{ color: T.text }}>
            {fmtCur(owed, l.currency)}
            <span className="block text-xs" style={{ color: T.mute }}>{t("owed of {amount}", { amount: fmtCur(l.amount, l.currency) })}</span>
          </p>
        )}
      </div>
      {owed !== null && repaid > 0 && (
        <div>
          <div className="h-1.5 rounded-full overflow-hidden" style={{ background: T.panelSoft }} role="progressbar" aria-label={t("{name} paid back", { name: l.person })} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full" style={{ width: `${pct}%`, background: T.jade }} />
          </div>
          <p className="text-xs mt-1 tabular-nums" style={{ color: T.mute }}>{t("Paid back {amount} so far", { amount: fmtCur(repaid, l.currency) })}</p>
        </div>
      )}
      {paying && status === "open" && (
        <div className="space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <Label htmlFor={`pay-${l.id}`}>{t("Amount paid back ({currency})", { currency: l.currency })}</Label>
              <MoneyInput id={`pay-${l.id}`} value={amt} onChange={setAmt} placeholder="0" max={max} />
            </div>
            <div>
              <Label htmlFor={`pay-date-${l.id}`}>{t("Day")}</Label>
              <DateFieldDMY id={`pay-date-${l.id}`} value={date} onChange={setDate} />
            </div>
          </div>
          {refused && <p role="alert" className="text-xs" style={{ color: T.coral }}>{refused}</p>}
          <div className="flex gap-2">
            <div className="flex-1">
              <PrimaryBtn
                color={T.jade}
                disabled={!amt}
                onClick={() => {
                  const n = parseAmount(amt);
                  const why = n === null ? REFUSED.not_positive : onPay(n, date);
                  if (why) { setRefused(why); return; }
                  shutPaying();
                }}
              >{t("Save repayment")}</PrimaryBtn>
            </div>
            <button onClick={shutPaying} className="px-3 py-2.5 rounded-xl text-sm" style={{ color: T.mute }}>{t("Cancel")}</button>
          </div>
        </div>
      )}
      {/* A reminder you send yourself (docs/plans/lent-reminder.md): ESSA sends nothing and stores nothing. */}
      {reminder !== null && status === "open" && (
        <div className="space-y-2">
          <textarea
            aria-label={t("Reminder to {name}", { name: l.person })}
            value={reminder}
            onChange={(e) => setReminder(e.target.value)}
            rows={3}
            className="w-full rounded-xl px-3 py-2 text-sm"
            style={{ background: T.ink, color: T.text, border: `1px solid ${T.line}` }}
          />
          <div className="flex flex-wrap gap-1.5">
            <button onClick={() => { void copy(reminder); }} className="text-xs px-3 py-1.5 rounded-lg" style={{ border: `1px solid ${T.line}`, color: T.text }}>{copied === "yes" ? t("Copied ✓") : t("Copy")}</button>
            <a href={whatsappLink(reminder)} target="_blank" rel="noopener noreferrer" className="text-xs px-3 py-1.5 rounded-lg" style={{ border: `1px solid ${T.jade}`, color: T.jade }}>{t("Open WhatsApp")}</a>
          </div>
          {copied === "failed" && <p role="alert" className="text-xs" style={{ color: T.coral }}>{t("Couldn't copy. Select the words above and copy them yourself.")}</p>}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {status === "open" && reminder === null && owed !== null && (
          <button
            onClick={() => setReminder(lentReminderText({ person: l.person, amount: fmtCur(l.amount, l.currency).replace(/\.00$/, ""), owed: fmtCur(owed, l.currency).replace(/\.00$/, ""), date: dmy(l.date), partly: repaid > 0 }))}
            className="text-xs px-3 py-1.5 rounded-lg" style={{ border: `1px solid ${T.line}`, color: T.text }}
          >{t("Remind")}</button>
        )}
        {status === "open" && !paying && (
          <button onClick={() => setPaying(true)} className="text-xs px-3 py-1.5 rounded-lg" style={{ border: `1px solid ${T.jade}`, color: T.jade }}>{t("Paid back")}</button>
        )}
        {status === "open" && (
          <button onClick={() => { if (confirm(t("Close the loan to {name}? What's still owed won't be counted.", { name: l.person }))) onClose(); }} className="text-xs px-3 py-1.5 rounded-lg" style={{ border: `1px solid ${T.line}`, color: T.mute }}>{t("Close it")}</button>
        )}
        {status === "closed" && (
          <button onClick={onReopen} className="text-xs px-3 py-1.5 rounded-lg" style={{ border: `1px solid ${T.line}`, color: T.mute }}>{t("Reopen")}</button>
        )}
        <button onClick={() => { if (confirm(`${t("Delete the loan to {name}?", { name: l.person })} ${kept30Days()}`)) onDelete(); }} className="text-xs px-3 py-1.5 rounded-lg" style={{ border: `1px solid ${T.line}`, color: T.coral }}>{t("Delete")}</button>
      </div>
    </li>
  );
}

export default function LentScreen({ financials, onChange }: { financials: LocalFinancials; onChange: (f: LocalFinancials) => void }) {
  const T = useTheme();
  const today = isoLocalDay(new Date());
  const [person, setPerson] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<Currency>("USD");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");

  const lbpRate = lbpRateOf(financials);
  const codes = ledgerCodes(financials);
  const max = moneyMaxFor(currency, lbpRate, financials.rates);
  const loans = financials.moneyLent ?? [];
  const totals = lentTotals(financials, makeToUSDLive(financials));
  const open = loans.filter((l) => lentStatus(l) === "open").sort((a, b) => a.date.localeCompare(b.date));
  const done = loans.filter((l) => lentStatus(l) !== "open").sort((a, b) => b.date.localeCompare(a.date));

  function add() {
    const n = parseAmount(amount);
    if (!person.trim() || n === null || n <= 0) return;
    onChange(addLent(financials, buildLent({ person, amount: n, currency, date, note }, lbpRate)));
    setPerson(""); setAmount(""); setNote(""); setDate(today);
  }

  const row = (l: StoredLent) => (
    <LoanRow
      key={l.id} l={l} today={today} max={moneyMaxFor(l.currency, lbpRate, financials.rates)}
      onPay={(a, d) => { const r = addRepayment(financials, l.id, { amount: a, date: d }); if (!r.ok) return REFUSED[r.reason]; onChange(r.data); return null; }}
      onClose={() => onChange(closeLent(financials, l.id))}
      onReopen={() => onChange(reopenLent(financials, l.id))}
      onDelete={() => onChange(deleteLent(financials, l.id))}
    />
  );

  return (
    <main className="min-h-screen px-4 py-8 md:px-10" style={{ background: T.ink }}>
      <div className="max-w-3xl mx-auto space-y-6">

        <div>
          <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>ESSA</p>
          <h1 className="text-3xl mt-1" style={SERIF}>{t("Money you lent")}</h1>
          <p className="text-sm mt-2" style={{ color: T.mute }}>{t("Money others owe you, and what they've paid back.")}</p>
        </div>

        {open.length > 0 && (
          <div className="rounded-2xl px-5 py-4" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
            <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>{t("Owed to you")}</p>
            <p className="text-2xl font-medium tabular-nums mt-0.5" style={{ ...SERIF, color: T.text }}>{money(totals.owedUSD)}</p>
            <p className="text-xs mt-1" style={{ color: T.mute }}>{tn(totals.people, "By {n} person, {rates}.", "By {n} people, {rates}.", { rates: codes.length > 2 ? t("other currencies at today's rates") : t("lira at today's rate") })}</p>
            <NotCountedLine names={totals.notCounted} />
          </div>
        )}

        <div className="rounded-2xl p-5 space-y-3" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <p className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.mute }}>{t("Add money you lent")}</p>
          <div>
            <Label htmlFor="lent-person">{t("Who")}</Label>
            <FocusInput id="lent-person" value={person} placeholder={t("Name")} onChange={(e) => setPerson(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="lent-amount">{t("Amount")}</Label>
              <MoneyInput id="lent-amount" value={amount} onChange={setAmount} placeholder="0" max={max} />
            </div>
            <div>
              <Label>{t("Currency")}</Label>
              <CurrencyToggle value={currency} onChange={setCurrency} codes={codes} />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <Label htmlFor="lent-date">{t("Day you lent it")}</Label>
              <DateFieldDMY id="lent-date" value={date} onChange={setDate} />
            </div>
            <div>
              <Label htmlFor="lent-note">{t("Note")}</Label>
              <FocusInput id="lent-note" value={note} placeholder={t("Optional")} onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>
          <PrimaryBtn onClick={add} color={T.brass} disabled={!person.trim() || !amount || overLimit(amount, max)}>{t("+ Add")}</PrimaryBtn>
          <p className="text-xs" style={{ color: T.mute }}>{t("This keeps a note of who owes you. It doesn't change your cash, income or spending.")}</p>
        </div>

        {loans.length === 0 ? (
          <div className="text-center py-12">
            <p className="text-sm" style={{ color: T.mute }}>{t("Nobody owes you money here yet.")}</p>
          </div>
        ) : (
          <>
            {open.length > 0 && <ul aria-label={t("Owed to you")} className="space-y-2.5">{open.map(row)}</ul>}
            {done.length > 0 && (
              <section className="space-y-2.5">
                <p className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.mute }}>{t("Paid back or closed")}</p>
                <ul aria-label={t("Paid back or closed")} className="space-y-2.5">{done.map(row)}</ul>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
