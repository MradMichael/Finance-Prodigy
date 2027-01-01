"use client";

// Phase 9-N, phase 4a (plan "ESSA beyond two currencies", owner: "Start phase 4"): the currencies beyond USD and LBP,
// on the Currency screen. Each one's rate both ways round and how long since it was checked, a "still right" confirm
// and an edit; and a form to add one. The rate is typed either way round (euros per dollar, or dollars per euro) and
// stored one way (units per 1 USD). An account that has added none sees only the "Add a currency" button.
//
// ALL WORDING HERE IS DRAFTED, AWAITING THE OWNER'S APPROVAL (listed in the phase 4a PR).
import { useState } from "react";
import type { LocalFinancials } from "../lib/localData";
import { ledgerCodes, addCurrency, addCurrencyProblem, setCurrencyRate, confirmCurrencyRate, ratePerUSDFrom, type RateWay } from "../lib/localData";
import { rateBoundsFor } from "../lib/currencyBook";
import { rateAge } from "../lib/rateAge";
import { parseAmount } from "../lib/amount";
import { useTheme } from "../contexts/ThemeContext";
import { PrimaryBtn } from "./form/Primitives";
import { currencyName, number } from "../lib/figures";
import { apart, t, tn } from "../lib/words";

/** A rate for showing: up to 4 significant decimals, as typed rates are (0.92, 1.087, 3.6725). */
export const showRate = (r: number) => number(r, r >= 100 ? 0 : 4);

/** "1 USD = 0.92 EUR · 1 EUR = 1.087 USD": a rate (units per 1 USD) both ways round. */
export function bothWays(code: string, ratePerUSD: number): string {
  return `${apart(`1 USD = ${showRate(ratePerUSD)} ${code}`)} · ${apart(`1 ${code} = ${showRate(1 / ratePerUSD)} USD`)}`;
}

/** A rate box with its way-round toggle and the two-way line under it. */
function RateField({ id, code, raw, onRaw, way, onWay }: {
  id: string; code: string; raw: string; onRaw: (v: string) => void; way: RateWay; onWay: (w: RateWay) => void;
}) {
  const T = useTheme();
  const shown = code || "…";
  const rate = ratePerUSDFrom(parseAmount(raw) ?? Number.NaN, way);
  return (
    <div className="space-y-1.5">
      <div className="flex rounded-lg overflow-hidden" style={{ border: `1px solid ${T.line}` }} role="group" aria-label={t("Which way round")}>
        {(["perUSD", "usdPer"] as RateWay[]).map((w, i) => (
          <button
            key={w} type="button" onClick={() => onWay(w)} aria-pressed={way === w}
            className="flex-1 py-2 text-xs font-semibold"
            style={{ background: way === w ? T.jade + "25" : T.panelSoft, color: way === w ? T.jade : T.mute, borderInlineEnd: i === 0 ? `1px solid ${T.line}` : undefined }}
          >
            {w === "perUSD" ? t("{rate} per $1", { rate: shown }) : t("$ per 1 {code}", { code: shown })}
          </button>
        ))}
      </div>
      <input
        id={id} type="text" inputMode="decimal" autoComplete="off" value={raw} onChange={(e) => onRaw(e.target.value)}
        className="w-full rounded-xl px-4 py-2.5 text-sm tabular-nums"
        style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none" }}
        placeholder={way === "perUSD" ? "0.92" : "1.087"}
      />
      {rate !== null && code && <p className="text-[11px] px-1 tabular-nums" style={{ color: T.mute }}>{bothWays(code, rate)}</p>}
    </div>
  );
}

const PROBLEM: Record<"code" | "listed" | "rate", (code: string) => string> = {
  code: () => t("That isn't a currency code ESSA knows. Use the three letters, like EUR."),
  listed: (code) => t("{code} is already one of your currencies.", { code }),
  rate: (code) => {
    const { max } = rateBoundsFor(code);
    return t("Enter a rate above 0 and up to {most} {code} per $1.", { most: number(max), code: code || t("units") });
  },
};

function CurrencyRow({ financials, onChange, code }: { financials: LocalFinancials; onChange: (d: LocalFinancials) => void; code: string }) {
  const T = useTheme();
  const book = financials.rates?.[code];
  const [editing, setEditing] = useState(false);
  const [raw, setRaw] = useState("");
  const [way, setWay] = useState<RateWay>("perUSD");
  const [confirmed, setConfirmed] = useState(false);
  if (!book) return null;
  const age = rateAge(book.updatedAt);
  const typed = ratePerUSDFrom(parseAmount(raw) ?? Number.NaN, way);
  const { min, max } = rateBoundsFor(code);
  const typedOk = typed !== null && typed >= min && typed <= max;
  function save() {
    if (!typedOk || typed === null) return;
    onChange(setCurrencyRate(financials, code, typed));
    setEditing(false); setRaw(""); setConfirmed(false);
  }
  const warn = age && age.level !== "fresh";
  const color = age?.level === "stale" ? T.coral : T.brass;
  return (
    <div className="rounded-xl p-3.5 space-y-2" style={{ background: T.ink, border: `1px solid ${T.line}` }} data-testid={`currency-row-${code}`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium" style={{ color: T.text }}>{code} <span style={{ color: T.mute }}>· {currencyName(code)}</span></span>
        {!editing && (
          <button type="button" onClick={() => setEditing(true)} className="text-xs px-2 py-1 rounded-lg" style={{ color: T.brass }} aria-label={t("Change the {code} rate", { code })}>
            {t("Change rate")}
          </button>
        )}
      </div>
      <p className="text-xs tabular-nums" style={{ color: T.text }}>{bothWays(code, book.live)}</p>
      {warn && !editing && (
        <div className="space-y-2">
          <p className="text-[11px] font-medium" style={{ color }}>⚠ {tn(age.ageDays, "Rate last updated {n} days ago.", "Rate last updated {n} days ago.")}</p>
          <button
            type="button"
            onClick={() => { onChange(confirmCurrencyRate(financials, code)); setConfirmed(true); }}
            className="w-full sm:w-auto min-h-[44px] rounded-xl px-4 text-sm font-medium"
            style={{ background: "transparent", border: `1px solid ${color}`, color }}
          >
            {t("Still {rate} per $1 — confirm", { rate: `${showRate(book.live)} ${code}` })}
          </button>
        </div>
      )}
      {!warn && confirmed && <p className="text-[11px]" style={{ color: T.mute }}>{t("Rate confirmed today.")}</p>}
      {editing && (
        <div className="space-y-2">
          <RateField id={`rate-${code}`} code={code} raw={raw} onRaw={setRaw} way={way} onWay={setWay} />
          {raw !== "" && !typedOk && <p className="text-[11px] px-1" style={{ color: T.coral }}>{PROBLEM.rate(code)}</p>}
          <div className="flex gap-2">
            <div className="flex-1"><PrimaryBtn onClick={save} color={T.jade} disabled={!typedOk}>{t("Save rate")}</PrimaryBtn></div>
            <button type="button" onClick={() => { setEditing(false); setRaw(""); }} className="min-h-[44px] rounded-xl px-4 text-sm" style={{ color: T.mute, border: `1px solid ${T.line}` }}>
              {t("Cancel")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function OtherCurrenciesPanel({ financials, onChange }: { financials: LocalFinancials; onChange: (d: LocalFinancials) => void }) {
  const T = useTheme();
  const added = ledgerCodes(financials).filter((c) => c !== "USD" && c !== "LBP");
  const [adding, setAdding] = useState(false);
  const [code, setCode] = useState("");
  const [raw, setRaw] = useState("");
  const [way, setWay] = useState<RateWay>("perUSD");
  const clean = code.trim().toUpperCase();
  const rate = ratePerUSDFrom(parseAmount(raw) ?? Number.NaN, way);
  const problem = addCurrencyProblem(financials, clean, rate);
  // Said once each box has something in it: the code's problem as soon as it has three letters, the rate's once typed.
  const shownProblem = problem === "rate" ? (raw !== "" ? problem : null) : problem && clean.length >= 3 ? problem : null;
  function add() {
    if (problem !== null || rate === null) return;
    onChange(addCurrency(financials, clean, rate));
    setAdding(false); setCode(""); setRaw(""); setWay("perUSD");
  }
  return (
    <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
      <p className="text-xs uppercase tracking-widest mb-2" style={{ color: T.mute }}>{t("Other currencies")}</p>
      {added.length === 0 && !adding && (
        <p className="text-[11px] mb-3" style={{ color: T.mute }}>{t("Keep savings in another currency, like euros? Add it with today's rate.")}</p>
      )}
      {added.length > 0 && (
        <div className="space-y-2 mb-3">
          {added.map((c) => <CurrencyRow key={c} financials={financials} onChange={onChange} code={c} />)}
          <p className="text-[11px] px-1" style={{ color: T.mute }}>{t("Used for accounts, assets and goals held in these currencies, valued at today's rate.")}</p>
        </div>
      )}
      {adding ? (
        <div className="space-y-2">
          <label htmlFor="add-currency-code" className="block text-[11px] px-1" style={{ color: T.mute }}>{t("Currency code")}</label>
          <input
            id="add-currency-code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={3} autoCapitalize="characters"
            className="w-full rounded-xl px-4 py-2.5 text-sm uppercase"
            style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none" }}
            placeholder="EUR"
          />
          {clean.length === 3 && problem !== "code" && <p className="text-[11px] px-1" style={{ color: T.mute }}>{currencyName(clean)}</p>}
          <label htmlFor="add-currency-rate" className="block text-[11px] px-1 pt-1" style={{ color: T.mute }}>{t("Today's rate")}</label>
          <RateField id="add-currency-rate" code={clean.length === 3 ? clean : ""} raw={raw} onRaw={setRaw} way={way} onWay={setWay} />
          {shownProblem && <p className="text-[11px] px-1" style={{ color: T.coral }} role="alert">{PROBLEM[shownProblem](clean)}</p>}
          <div className="flex gap-2">
            <div className="flex-1"><PrimaryBtn onClick={add} color={T.jade} disabled={problem !== null}>{problem === null ? t("Add {code}", { code: clean }) : t("Add")}</PrimaryBtn></div>
            <button type="button" onClick={() => { setAdding(false); setCode(""); setRaw(""); }} className="min-h-[44px] rounded-xl px-4 text-sm" style={{ color: T.mute, border: `1px solid ${T.line}` }}>
              {t("Cancel")}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="text-[11px] px-2.5 py-1.5 rounded-lg"
          style={{ background: T.panelSoft, color: T.brass, border: `1px solid ${T.line}` }}>
          {t("+ Add a currency")}
        </button>
      )}
    </div>
  );
}
