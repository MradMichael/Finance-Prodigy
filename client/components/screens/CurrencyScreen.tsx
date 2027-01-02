"use client";

import { useState } from "react";
import type { LocalFinancials } from "../../lib/localData";
import { moneyEquals, paydayOf, recordRateEdit, confirmRate, lbpRateOf, makeToUSDLive, ledgerCodes } from "../../lib/localData";
import { computeHoldingsByCurrency, computeSpendByCurrency } from "../../lib/computeDashboard";
import { rateAge } from "../../lib/rateAge";
import { rateBoundsFor } from "../../lib/currencyBook";
import { useTheme } from "../../contexts/ThemeContext";
import { SERIF, money, fmtCur } from "./shared";
import Donut from "../charts/Donut";
import ForeignCashPanel from "../ForeignCashPanel";
import OtherCurrenciesPanel from "../OtherCurrenciesPanel";
import CurrencyTrendsPanel from "../CurrencyTrendsPanel";
import { paydayToday,currentCycleKey, periodNoun, cycleLabel, type CycleKey } from "../../lib/period";
import { parseAmount, limitLine, cutLine } from "../../lib/amount";
import { LimitLine, NumberInput } from "../form/Primitives";
import { holdingsNotCounted } from "../../lib/missing";
import { holdingsEntriesLeftOut } from "../../lib/missingEntries";
import { NotCountedLine } from "../MissingLines";
import { gained, lira, percent } from "../../lib/figures";
import { t, tn } from "../../lib/words";
import { thisPeriod } from "../../lib/phrases";

/**
 * Moved here from SetupScreen 2026-09-13, behaviour unchanged. The rate is
 * not one-time configuration -- it needs periodic maintenance, which is what
 * RateStaleness exists to prompt -- so it belongs on the screen that shows
 * what the rate does, next to the figures it moves.
 *
 * Bounds on the LBP/USD rate. This is a DIVISOR on every dual-currency figure
 * in the app, so an absurd value magnifies rather than merely offsets: at a
 * rate of 0.01, L£100 reads as $10,000. The field previously accepted any
 * positive number, so the entire fractional range was reachable by typing.
 *
 * Floor 100: far below any rate this app has ever seen (1,500 / 15,000 /
 * 89,500 across its history) while eliminating the fractional range entirely.
 * Ceiling 10,000,000: over 100x the current rate, ample room for further
 * devaluation without admitting a mistyped extra six digits.
 */
// 9-N phase 3: the lira rate's range, from the per-currency table (unchanged: 100 to 10,000,000).
const { min: LBP_RATE_MIN, max: LBP_RATE_MAX } = rateBoundsFor("LBP");

// LBP is volatile enough that a stale rate silently undermines the app's
// one real differentiator (accurate dual-currency tracking) — surface it
// instead of letting it quietly go out of date unnoticed.
//
// Rate staleness, phase 1 (owner-approved 2026-11-05): the warning carries
// its own answer. "Still L£X per $1" is confirmRate -- the check time moves,
// nothing else does -- so a rate that hasn't moved costs one tap rather than
// a retype. Shown wherever the warning is (3 days on); a rate never edited
// stays silent (owner's answer 3), so it has nothing to confirm either.
function RateStaleness({ updatedAt, rate, onConfirm, justConfirmed }: { updatedAt?: string; rate: number; onConfirm: () => void; justConfirmed: boolean }) {
  const T = useTheme();
  // Phase 3 commit 1: thresholds and day-counting from rateAge, the one place
  // they live (same values: nudge from 3, stale from 14, calendar days).
  const age = rateAge(updatedAt);
  if (!age) return null;
  const days = age.ageDays;
  if (age.level === "fresh") {
    // Said only on the visit the tap happened, so it reads as the answer to it.
    return justConfirmed ? (
      <p className="text-[11px] mt-1.5 px-1" style={{ color: T.mute }}>{t("Rate confirmed today.")}</p>
    ) : null; // recently updated — no need to nag
  }
  const stale = age.level === "stale";
  const color = stale ? T.coral : T.brass;
  return (
    <div className="mt-1.5 px-1 space-y-2">
      <p className="text-[11px] font-medium" style={{ color }}>
        ⚠ {stale
          ? tn(days, "Rate last updated {n} days ago. LBP moves fast, double-check it's still accurate.", "Rate last updated {n} days ago. LBP moves fast, double-check it's still accurate.")
          : tn(days, "Rate last updated {n} days ago.", "Rate last updated {n} days ago.") /* never 1: silent under 3 days */}
      </p>
      <button
        type="button"
        onClick={onConfirm}
        className="w-full sm:w-auto min-h-[44px] rounded-xl px-4 text-sm font-medium"
        style={{ background: "transparent", border: `1px solid ${color}`, color }}
      >
        {t("Still {rate} per $1 — confirm", { rate: fmtCur(rate, "LBP") })}
      </button>
    </div>
  );
}

export default function CurrencyScreen({ financials, onChange }: { financials: LocalFinancials; onChange: (updated: LocalFinancials) => void }) {
  const T = useTheme();
  const lbpRate = lbpRateOf(financials);
  const startDay = paydayOf(financials);

  // Draft state, committed on blur. Bounding per keystroke would rewrite the
  // display back mid-entry and make a rate impossible to type; bounds are
  // applied once, on blur, against the finished value.
  const [lbpRateInput, setLbpRateInput] = useState<string | null>(null);
  // TODO 152, PR C (M8): past the most while typed, said; cut when left, said until the box changes.
  const [rateCut, setRateCut] = useState(false);
  const rateOver = (parseAmount(lbpRateInput ?? "") ?? 0) > LBP_RATE_MAX;
  const rateLine = rateOver ? limitLine(LBP_RATE_MAX) : rateCut ? cutLine(LBP_RATE_MAX) : "";
  const [justConfirmed, setJustConfirmed] = useState(false);
  function confirmLbpRate() {
    onChange(confirmRate(financials));
    setJustConfirmed(true);
  }
  function commitLbpRate(raw: string) {
    const parsed = parseAmount(raw);
    // An empty or unparseable field is discarded, never committed and never
    // stamped as "just updated" -- a rejected edit must not read as verified.
    // C6 (2026-11-05): nor is an unchanged one. The field shows the live rate,
    // so tapping in and out committed it and stamped "just updated" with
    // nothing checked; and recordRateEdit would advance the edit time, which
    // orders a two-device clash. Only a changed value is an edit -- "still
    // correct" is confirmRate's job.
    const clamped = parsed === null ? lbpRate : Math.min(LBP_RATE_MAX, Math.max(LBP_RATE_MIN, parsed));
    setRateCut(parsed !== null && parsed > LBP_RATE_MAX);
    if (clamped !== lbpRate) {
      // Plan J (merged in session 23, bafa688): the edit goes in the dated log too (recordRateEdit), so entries keep their own day's rate.
      onChange(recordRateEdit(financials, clamped));
      setJustConfirmed(false); // an edit, not a confirm: "confirmed today" would misdescribe it
    }
    setLbpRateInput(null);
  }
  const toUSD = makeToUSDLive(financials);
  const [stressRate, setStressRate] = useState(lbpRate);
  const [showAllRateHistory, setShowAllRateHistory] = useState(false);

  // ── Spend by currency: this month's transactions + active recurring,
  // native currency (not converted) so this actually measures which
  // currency money is changing hands in, not just USD-equivalent totals. ──
  const currentYm = currentCycleKey(new Date(), startDay);
  const noun = periodNoun(paydayToday(startDay));
  // TRANSFER (2.4.55) excluded too -- not spend, and its amount can be
  // negative (an incoming leg), which would corrupt this currency total.
  // Session 19: the shared spending rule (lib/spending.ts): a change-back nets against Wants; income, transfers and other reimbursements stay out. Each currency in its own units.
  // 9-N phase 4b: the same sums, in computeSpendByCurrency, with each other currency spent in, in dollars at today's rate.
  const { usd: spendUSD, lbp: spendLBP, others: spendOthers } = computeSpendByCurrency(financials, currentYm, new Date(), startDay);
  const spendTotalUSD = toUSD(spendUSD, "USD") + toUSD(spendLBP, "LBP") + spendOthers.reduce((s, o) => s + o.usd, 0);

  // See computeHoldingsByCurrency's own doc comment for why debts are
  // deliberately excluded from this bucket while goals are included.
  const { usdAssets, lbpAssets, others, holdingsTotalUSD } = computeHoldingsByCurrency(financials, lbpRate);
  // TODO 152, PR B (M4); PR B3a: and the entries left out of the goals' saved figures and the balances' expected ones.
  const holdingsLeftOut = [...holdingsNotCounted(financials), ...holdingsEntriesLeftOut(financials)];

  const lbpAtStress = stressRate > 0 ? lbpAssets / stressRate : 0;
  const lbpAtCurrent = toUSD(lbpAssets, "LBP");
  const stressLossUSD = lbpAtCurrent - lbpAtStress;

  const colors = { usd: T.jade, lbp: T.brass };
  // 9-N phase 4a: each other currency held, in turn.
  const otherColors = [T.sky, T.coral, T.mute];
  // Every figure on this page is shown in its own native currency AND its
  // equivalent in the other one -- the whole point of a currency-exposure
  // page is comparing the two, not just converting everything to USD and
  // hiding which currency the money is actually held/spent in.
  const toLBP = (usd: number) => Math.round(usd * lbpRate);

  // 2.4.45: lbpRateHistory is already correctly maintained (page.tsx's own
  // snapshot() keeps the current month's entry in sync with the live rate
  // on every update) but nothing anywhere displayed it -- a user had no way
  // to see when or how the reference rate moved. Reverse-chronological;
  // % change is against the entry immediately BEFORE this one in time (the
  // next-older entry in this already-newest-first array, i.e. index i+1).
  const rateHistoryDesc = [...(financials.lbpRateHistory ?? [])].sort((a, b) => b.ym.localeCompare(a.ym));
  // lbpRateHistory is CYCLE-keyed (period.ts:50) -- same reasoning as
  // SetupScreen's income history. See 2.4.120.
  const monthLabel = (ym: CycleKey) => cycleLabel(ym, startDay);

  return (
    <main className="min-h-screen px-4 py-8 md:px-10" style={{ background: T.ink }}>
      <div className="max-w-3xl mx-auto space-y-6">

        <div>
          <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>ESSA</p>
          <h1 className="text-3xl mt-1" style={SERIF}>{t("Currency")}</h1>
          <p className="text-sm mt-2" style={{ color: T.mute }}>
            {/* Currencies phase 7b: drafted wording once a currency beyond USD and LBP is added. */}
            {ledgerCodes(financials).length > 2
              ? t("How much of your money moves in each of your currencies, and what a further devaluation would mean for it.")
              : t("How much of your money moves in Lebanese Pounds, and what a further devaluation would mean for it.")}
          </p>
        </div>

        {/* Reference rate — moved from Setup 2026-09-13, behaviour unchanged */}
        <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <label htmlFor="currency-lbp-rate" className="block text-xs uppercase tracking-widest mb-2" style={{ color: T.mute }}>{t("LBP / USD exchange rate")}</label>
          <NumberInput
            id="currency-lbp-rate"
            className="w-full rounded-xl px-4 py-2.5 text-sm tabular-nums"
            style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none" }}
            // min/max bound the up and down keys; commitLbpRate clamps the
            // finished value on blur for anything typed, pasted, or
            // autofilled past them.
            inputMode="decimal" min={LBP_RATE_MIN} max={LBP_RATE_MAX} step={500}
            value={lbpRateInput ?? lbpRateOf(financials)}
            onChange={(raw) => { setRateCut(false); setLbpRateInput(raw); }}
            onLeave={commitLbpRate}
            placeholder="89500"
            aria-describedby={rateLine ? "currency-lbp-rate-limit" : undefined}
          />
          <LimitLine id="currency-lbp-rate-limit" text={rateLine} />
          <p className="text-[11px] mt-1.5 px-1" style={{ color: T.mute }}>
            {t("Used to convert L£ amounts to $ across the app. Every figure on this page depends on it.")}
          </p>
          <RateStaleness updatedAt={financials.lbpRateUpdatedAt} rate={lbpRate} onConfirm={confirmLbpRate} justConfirmed={justConfirmed} />
        </div>

        {/* 9-N phase 4a: currencies beyond USD and LBP, for savings */}
        <OtherCurrenciesPanel financials={financials} onChange={onChange} />

        {/* Foreign cash (model 2): the sheets */}
        <ForeignCashPanel financials={financials} onChange={onChange} />

        {/* Spend by currency */}
        <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <p className="text-xs uppercase tracking-widest mb-4" style={{ color: T.mute }}>{noun === "month" ? t("This month's spending, by currency") : t("This cycle's spending, by currency")}</p>
          {moneyEquals(spendTotalUSD, 0) ? (
            <p className="text-sm" style={{ color: T.mute }}>{t("No spending logged yet {period}.", { period: thisPeriod(noun) })}</p>
          ) : (
            <div className="flex items-center gap-6 flex-wrap">
              <Donut
                segments={[
                  { value: toUSD(spendUSD, "USD"), color: colors.usd, label: "USD" },
                  { value: toUSD(spendLBP, "LBP"), color: colors.lbp, label: "LBP" },
                  ...spendOthers.map((o, i) => ({ value: o.usd, color: otherColors[i % otherColors.length], label: o.code })),
                ]}
                trackColor={T.line} labelColor={T.text} sublabelColor={T.mute}
                centerLabel={money(spendTotalUSD)} centerSublabel={thisPeriod(noun)}
              />
              <div className="flex-1 min-w-[180px] space-y-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2" style={{ color: T.text }}>
                    <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: colors.usd }} /> USD
                  </span>
                  <span className="text-end">
                    <span style={{ color: T.text }}>{money(spendUSD)}</span>
                    <span style={{ color: T.mute }}> · {percent(Math.round((toUSD(spendUSD, "USD") / spendTotalUSD) * 100))}</span>
                    <br />
                    <span className="text-[10px]" style={{ color: T.mute }}>≈ {fmtCur(toLBP(spendUSD), "LBP")}</span>
                  </span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2" style={{ color: T.text }}>
                    <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: colors.lbp }} /> LBP
                  </span>
                  <span className="text-end">
                    <span style={{ color: T.text }}>{fmtCur(spendLBP, "LBP")}</span>
                    <span style={{ color: T.mute }}> · {percent(Math.round((toUSD(spendLBP, "LBP") / spendTotalUSD) * 100))}</span>
                    <br />
                    <span className="text-[10px]" style={{ color: T.mute }}>≈ {money(toUSD(spendLBP, "LBP"))}</span>
                  </span>
                </div>
                {spendOthers.map((o, i) => (
                  <div key={o.code} className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2" style={{ color: T.text }}>
                      <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: otherColors[i % otherColors.length] }} /> {o.code}
                    </span>
                    <span className="text-end">
                      <span style={{ color: T.text }}>{fmtCur(o.native, o.code)}</span>
                      <span style={{ color: T.mute }}> · {percent(Math.round((o.usd / spendTotalUSD) * 100))}</span>
                      <br />
                      <span className="text-[10px]" style={{ color: T.mute }}>≈ {money(o.usd)}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Holdings by currency */}
        <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <p className="text-xs uppercase tracking-widest mb-1" style={{ color: T.mute }}>{t("Cash & assets, by currency")}</p>
          <p className="text-[11px] mb-4" style={{ color: T.mute }}>
            {t("Tracked balances, assets, and goals — each counted in whichever currency it's held in. Your safety net is always USD. Debts aren't counted here: a liability moves the opposite direction from an asset when LBP devalues, so it isn't “exposure” in the same sense.")}
          </p>
          <NotCountedLine names={holdingsLeftOut} className="text-xs mb-3" />
          {moneyEquals(holdingsTotalUSD, 0) && holdingsLeftOut.length > 0 ? null : moneyEquals(holdingsTotalUSD, 0) ? (
            <p className="text-sm" style={{ color: T.mute }}>{t("No LBP or USD assets/balances tracked yet.")}</p>
          ) : (
            <div className="flex items-center gap-6 flex-wrap">
              <Donut
                segments={[
                  { value: toUSD(usdAssets, "USD"), color: colors.usd, label: "USD" },
                  { value: toUSD(lbpAssets, "LBP"), color: colors.lbp, label: "LBP" },
                  ...others.map((o, i) => ({ value: o.usd, color: otherColors[i % otherColors.length], label: o.code })),
                ]}
                trackColor={T.line} labelColor={T.text} sublabelColor={T.mute}
                centerLabel={money(holdingsTotalUSD)} centerSublabel={t("tracked")}
              />
              <div className="flex-1 min-w-[180px] space-y-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2" style={{ color: T.text }}>
                    <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: colors.usd }} /> USD
                  </span>
                  <span className="text-end">
                    <span style={{ color: T.text }}>{money(usdAssets)}</span>
                    <span style={{ color: T.mute }}> · {percent(Math.round((toUSD(usdAssets, "USD") / holdingsTotalUSD) * 100))}</span>
                    <br />
                    <span className="text-[10px]" style={{ color: T.mute }}>≈ {fmtCur(toLBP(usdAssets), "LBP")}</span>
                  </span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2" style={{ color: T.text }}>
                    <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: colors.lbp }} /> LBP
                  </span>
                  <span className="text-end">
                    <span style={{ color: T.text }}>{fmtCur(lbpAssets, "LBP")}</span>
                    <span style={{ color: T.mute }}> · {percent(Math.round((toUSD(lbpAssets, "LBP") / holdingsTotalUSD) * 100))}</span>
                    <br />
                    <span className="text-[10px]" style={{ color: T.mute }}>≈ {money(toUSD(lbpAssets, "LBP"))}</span>
                  </span>
                </div>
                {others.map((o, i) => (
                  <div key={o.code} className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2" style={{ color: T.text }}>
                      <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: otherColors[i % otherColors.length] }} /> {o.code}
                    </span>
                    <span className="text-end">
                      <span style={{ color: T.text }}>{fmtCur(o.native, o.code)}</span>
                      <span style={{ color: T.mute }}> · {percent(Math.round((o.usd / holdingsTotalUSD) * 100))}</span>
                      <br />
                      <span className="text-[10px]" style={{ color: T.mute }}>≈ {money(o.usd)}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Devaluation stress-test */}
        {lbpAssets > 0 && (
          <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
            <p className="text-xs uppercase tracking-widest mb-1" style={{ color: T.mute }}>{t("Devaluation stress-test")}</p>
            <p className="text-[11px] mb-4" style={{ color: T.mute }}>
              {t("What your {amount} in tracked assets, balances, and goals would be worth in USD at a worse exchange rate.", { amount: fmtCur(lbpAssets, "LBP") })}
            </p>
            <div className="flex items-center justify-between gap-3 mb-2">
              <span className="text-xs" style={{ color: T.mute }}>{t("Hypothetical rate")}</span>
              <span className="text-sm font-semibold tabular-nums" style={{ color: T.brass }}>{t("{rate} per $1", { rate: fmtCur(stressRate, "LBP") })}</span>{/* session 52 (R14): the one rate format */}
            </div>
            <input
              type="range" min={lbpRate} max={lbpRate * 3} step={500}
              value={stressRate}
              onChange={(e) => setStressRate(Number(e.target.value))}
              className="w-full" style={{ accentColor: T.brass }}
              aria-label={t("Hypothetical {code} exchange rate", { code: "LBP" })}
            />
            <div className="flex justify-between text-[10px] mt-1 mb-4" style={{ color: T.mute }}>
              <span>{t("today's rate")}</span>
              <span>{t("3× today's rate")}</span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl px-4 py-3" style={{ background: T.ink }}>
                <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>{t("Worth today")}</p>
                <p className="text-lg font-medium tabular-nums mt-0.5" style={{ ...SERIF, color: T.text }}>{money(lbpAtCurrent)}</p>
              </div>
              <div className="rounded-xl px-4 py-3" style={{ background: T.ink }}>
                <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>{t("Worth at this rate")}</p>
                <p className="text-lg font-medium tabular-nums mt-0.5" style={{ ...SERIF, color: stressLossUSD > 0 ? T.coral : T.text }}>{money(lbpAtStress)}</p>
              </div>
            </div>
            {stressLossUSD > 0 && (
              <p className="text-xs mt-3" style={{ color: T.coral }}>
                {t("A loss of {amount} in USD terms, with no change in your {code} balance itself.", { amount: money(stressLossUSD), code: "LBP" })}
              </p>
            )}
          </div>
        )}

        {/* Rate history (2.4.45) */}
        {rateHistoryDesc.length > 0 && (
          <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
            <p className="text-xs uppercase tracking-widest mb-3" style={{ color: T.mute }}>{t("Rate history")}</p>
            <div className="space-y-1.5">
              {rateHistoryDesc.slice(0, showAllRateHistory ? rateHistoryDesc.length : 12).map((entry, i, arr) => {
                const prior = arr[i + 1]; // next-older entry -- this array is newest-first
                const pctChange = prior && prior.value > 0 ? ((entry.value - prior.value) / prior.value) * 100 : null;
                return (
                  <div key={entry.ym} className="flex items-center justify-between text-xs">
                    <span style={{ color: T.mute }}>{monthLabel(entry.ym)}</span>
                    <span className="tabular-nums">
                      <span style={{ color: T.text }}>{lira(entry.value)}</span>
                      {pctChange != null && Math.abs(pctChange) >= 0.05 && (
                        // Coral = the LBP weakened (more L£ per $1, a rate increase);
                        // jade = it strengthened -- matches this app's own convention
                        // (coral for what erodes value, jade for what protects it),
                        // not a generic red/green up-down.
                        <span className="ms-2" style={{ color: pctChange > 0 ? T.coral : T.jade }}>
                          {pctChange > 0 ? gained(percent(pctChange, 1)) : percent(pctChange, 1)}
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
            {rateHistoryDesc.length > 12 && !showAllRateHistory && (
              <button
                onClick={() => setShowAllRateHistory(true)}
                className="text-[11px] mt-3 px-2.5 py-1.5 rounded-lg transition-all"
                style={{ background: T.panelSoft, color: T.brass, border: `1px solid ${T.line}` }}
              >
                {t("Show more")}
              </button>
            )}
          </div>
        )}

        {/* Currencies phase 7b: rate history and stress test for each currency added beyond USD and LBP */}
        <CurrencyTrendsPanel financials={financials} lbpRate={lbpRate} />

      </div>
    </main>
  );
}
