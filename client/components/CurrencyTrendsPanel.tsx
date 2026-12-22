"use client";

// Currencies phase 7b (docs/plans/currencies-phase-7.md; owner, 21 Dec 2026: "Build everything till the end"): on the
// Currency screen, the rate history and the devaluation stress test for each currency added beyond USD and LBP. LBP keeps
// its own sections above, unchanged. An account that has added no currency sees nothing here.
//
// ALL WORDING HERE IS DRAFTED, AWAITING THE OWNER'S APPROVAL (listed in the phase 7b PR).
import { useState } from "react";
import type { LocalFinancials } from "../lib/localData";
import { ledgerCodes, liveRateFor } from "../lib/localData";
import { computeHoldingsByCurrency } from "../lib/computeDashboard";
import { monthlyRates, worthAt, stressStep, rateChangePct } from "../lib/rateTrend";
import { useTheme } from "../contexts/ThemeContext";
import { SERIF, money, fmtCur } from "./screens/shared";
import { showRate } from "./OtherCurrenciesPanel";

const monthName = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleString("en-US", { month: "short", year: "numeric" });
};

export default function CurrencyTrendsPanel({ financials, lbpRate }: { financials: LocalFinancials; lbpRate: number }) {
  const T = useTheme();
  const codes = ledgerCodes(financials).filter((c) => c !== "USD" && c !== "LBP");
  const [picked, setPicked] = useState<string | null>(null);
  const [stress, setStress] = useState<{ code: string; rate: number } | null>(null);
  const [showAll, setShowAll] = useState(false);
  if (codes.length === 0) return null;

  const code = picked && codes.includes(picked) ? picked : codes[0];
  const live = liveRateFor(financials, code);
  const entry = (financials.currencies ?? []).find((c) => c.code === code);
  const history = monthlyRates(financials.rates?.[code], entry?.addedAt ?? new Date().toISOString().slice(0, 10));
  const held = computeHoldingsByCurrency(financials, lbpRate).others.find((o) => o.code === code)?.native ?? 0;
  const stressRate = stress?.code === code ? stress.rate : live ?? 0;
  const atToday = live ? worthAt(held, live) : 0;
  const atStress = worthAt(held, stressRate);
  const loss = atToday - atStress;

  return (
    <div data-testid="currency-trends" className="rounded-2xl p-5 space-y-4" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
      <div>
        <p className="text-xs uppercase tracking-widest" style={{ color: T.mute }}>Your other currencies</p>
        <p className="text-[11px] mt-1" style={{ color: T.mute }}>How each rate has moved, and what a weaker rate would mean for what you hold in it.</p>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Currency to look at">
        {codes.map((c) => (
          <button
            key={c} type="button" aria-pressed={c === code}
            onClick={() => { setPicked(c); setShowAll(false); }}
            className="text-xs font-semibold px-3 py-1.5 rounded-full"
            style={{ background: c === code ? T.jade + "25" : T.panelSoft, color: c === code ? T.jade : T.mute, border: `1px solid ${T.line}` }}
          >{c}</button>
        ))}
      </div>

      {held > 0 && live !== null && (
        <div>
          <p className="text-[10px] uppercase tracking-widest mb-1" style={{ color: T.mute }}>Devaluation stress-test</p>
          <p className="text-[11px] mb-3" style={{ color: T.mute }}>
            What your {fmtCur(held, code)} in tracked assets, balances, and goals would be worth in USD at a worse exchange rate.
          </p>
          <div className="flex items-center justify-between gap-3 mb-2">
            <span className="text-xs" style={{ color: T.mute }}>Hypothetical rate</span>
            <span className="text-sm font-semibold tabular-nums" style={{ color: T.brass }}>{showRate(stressRate)} {code} per $1</span>
          </div>
          <input
            type="range" min={live} max={live * 3} step={stressStep(live)}
            value={stressRate}
            onChange={(e) => setStress({ code, rate: Number(e.target.value) })}
            className="w-full" style={{ accentColor: T.brass }}
            aria-label={`Hypothetical ${code} exchange rate`}
          />
          <div className="flex justify-between text-[10px] mt-1 mb-3" style={{ color: T.mute }}>
            <span>today&apos;s rate</span>
            <span>3× today&apos;s rate</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl px-4 py-3" style={{ background: T.ink }}>
              <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>Worth today</p>
              <p className="text-lg font-medium tabular-nums mt-0.5" style={{ ...SERIF, color: T.text }}>{money(atToday)}</p>
            </div>
            <div className="rounded-xl px-4 py-3" style={{ background: T.ink }}>
              <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>Worth at this rate</p>
              <p className="text-lg font-medium tabular-nums mt-0.5" style={{ ...SERIF, color: loss > 0 ? T.coral : T.text }}>{money(atStress)}</p>
            </div>
          </div>
          {loss > 0 && (
            <p className="text-xs mt-3" style={{ color: T.coral }}>
              A loss of {money(loss)} in USD terms, with no change in your {code} balance itself.
            </p>
          )}
        </div>
      )}

      {history.length > 0 && (
        <div>
          <p className="text-[10px] uppercase tracking-widest mb-2" style={{ color: T.mute }}>Rate history</p>
          <div className="space-y-1.5">
            {history.slice(0, showAll ? history.length : 12).map((m, i) => {
              const prior = history[i + 1];
              const pct = prior ? rateChangePct(prior.value, m.value) : null;
              return (
                <div key={m.ym} data-testid="rate-month" className="flex items-center justify-between text-xs">
                  <span style={{ color: T.mute }}>{monthName(m.ym)}</span>
                  <span className="tabular-nums">
                    <span style={{ color: T.text }}>{showRate(m.value)} {code} per $1</span>
                    {pct != null && Math.abs(pct) >= 0.05 && (
                      // Coral = weakened (more units per $1), jade = strengthened, as LBP's history.
                      <span className="ml-2" style={{ color: pct > 0 ? T.coral : T.jade }}>{pct > 0 ? "+" : ""}{pct.toFixed(1)}%</span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
          {history.length > 12 && !showAll && (
            <button
              onClick={() => setShowAll(true)}
              className="text-[11px] mt-3 px-2.5 py-1.5 rounded-lg"
              style={{ background: T.panelSoft, color: T.brass, border: `1px solid ${T.line}` }}
            >Show more</button>
          )}
        </div>
      )}
    </div>
  );
}
