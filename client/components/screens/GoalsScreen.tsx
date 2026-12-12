"use client";

import { useState } from "react";
import type { LocalFinancials, PaymentMethod, StoredCard } from "../../lib/localData";
import { todayISO, applyGoalContribution, makeToUSDLive, countedTransactions, paydayOf, edited, saveCard as storeCard, cardRef, lbpRateOf, moneyMaxFor } from "../../lib/localData";
import { looksLikeMistypedIn } from "../../lib/entryGuards";
import LbpMistypeDialog from "../LbpMistypeDialog";
import type { computeDashboard } from "../../lib/computeDashboard";
import { useTheme } from "../../contexts/ThemeContext";
import { SERIF, money, fmtCur, currencySign } from "./shared";
import { PaymentMethodPicker, Label, DateFieldDMY, MoneyInput } from "../form/Primitives";
import FutureDateNote from "../form/FutureDateNote";
import { paydayToday, currentCycleKey, isInCycle, periodNoun } from "../../lib/period";
import { parseAmount, orZero, overLimit } from "../../lib/amount";
import { MISSING_EDIT } from "../../lib/missing";
import { MissingRowLine, NotCountedLine } from "../MissingLines";
import { goalFixSentence } from "../../lib/missingEntries";
import { achievedSentence } from "../../lib/goalAchieved";

export default function GoalsScreen({
  dashData,
  financials,
  onChange,
  onEdit,
}: {
  dashData:   ReturnType<typeof computeDashboard>;
  financials: LocalFinancials;
  onChange:   (f: LocalFinancials) => void;
  onEdit:     (id: string) => void;
}) {
  const T     = useTheme();
  const goals = dashData.goals;

  const [payGoalId,  setPayGoalId]  = useState<number | null>(null);
  const [payAmt,     setPayAmt]     = useState("");
  const [paySuccess, setPaySuccess] = useState<number | null>(null);
  // Phase 2.6.4: this screen's own, separate goal-contribution form (2.4.41
  // -- buildGoalContributionTx used to hardcode paymentMethod "other" here
  // too, found while designing the fix: InputPanel.tsx's inline
  // contributeToGoal is NOT the only entry point for this same builder).
  const [payMethod,    setPayMethod]    = useState<PaymentMethod>("cash");
  const [payCardId,    setPayCardId]    = useState<string | null>(null);
  const [payOtherNote, setPayOtherNote] = useState("");
  // 2.4.47: date defaults to today but is editable -- same gap InputPanel's
  // own contribution form and the debt-payment form shared. This form
  // already had a success confirmation (paySuccess below); only the date
  // field was missing here.
  const [payDate,      setPayDate]      = useState(todayISO());
  const [lbpConfirm,   setLbpConfirm]   = useState<{ dashGoalId: number; storedId: string; amount: number; currency?: string } | null>(null);

  const lbpRate = lbpRateOf(financials);
  const startDay = paydayOf(financials);
  const prefix = currentCycleKey(new Date(), startDay);
  const noun = periodNoun(paydayToday(startDay));
  // 2.4.122 -- two tiers, in this order:
  //
  //   1. goalId, the key buildGoalContributionTx now stamps. Survives a
  //      rename of the transaction, of the goal, and any future translation
  //      of the description.
  //   2. the "Goal:" prefix, for rows written before the key existed. This
  //      tier is PERMANENT and the literal is stored-data format, not copy:
  //      nothing distinguishes a pre-2.4.122 contribution from any other
  //      Savings row except that sentence, so dropping it would silently
  //      zero every existing account's contribution history.
  //
  // The cost of tier 2, accepted deliberately and pinned by a test: a
  // user-typed Savings row beginning "Goal:" is counted. Dropping real
  // history is the worse of the two errors.
  // TODO 152, PR B: a payment whose amount is missing is left out of this sum and its count.
  const goalTxThisMonth = countedTransactions(financials.transactions ?? []).filter(
    (t) => t.bucket === "SAVINGS" && isInCycle(t.date, prefix, startDay)
      && (t.goalId !== undefined || t.description.startsWith("Goal:"))
  );
  // Converted per-transaction before summing -- a contribution is always
  // in its own goal's currency (see buildGoalContributionTx), so this sum
  // is mixed-currency the moment any goal is LBP, not just a display nit.
  const toUSDLive = makeToUSDLive(financials); // 9-N phase 2: any currency, at today's rate as before
  const totalPaidThisMonth = goalTxThisMonth.reduce((s, t) => s + toUSDLive(t.amount, t.currency), 0);

  // Parameterized like InputPanel.tsx's own saveCard (Phase 2.6.4) -- this
  // screen owns financials.cards/onChange independently, so it needs its
  // own persistence call, but the same shape lets it share
  // PaymentMethodPicker without that component needing to know which
  // screen it's rendering in.
  function saveCard(type: StoredCard["type"], last4: string): StoredCard | null {
    // Plan H 5c: the shared saveCard; the same card typed twice is reused.
    const saved = storeCard(financials.cards, type, last4);
    if (!saved) return null;
    if (saved.cards !== financials.cards) onChange({ ...financials, cards: saved.cards });
    return saved.card;
  }

  // Session 52: a goal is found by its own id (the dashboard goal's storedId), not by its place in the list. The
  // dashboard and the stored list are separate props, and a place only matches while they are in step.
  const storedGoal = (storedId: string) => financials.goals.find((g) => g.id === storedId);

  // D-f (owner, session 56): the custom amount is the money field, with the lira mistype check an entry has.
  // The field applies its limit when it is left; Enter pays without leaving it, so the limit is applied here
  // too: the field shows the limit and nothing is paid until the next press.
  function pay(dashGoalId: number, storedId: string) {
    const amt = parseAmount(payAmt);
    if (!amt || amt <= 0) return;

    const rawGoal = storedGoal(storedId);
    if (!rawGoal) return;

    const max = moneyMaxFor(rawGoal.currency, lbpRate, financials.rates);
    if (amt > max) { setPayAmt(String(max)); return; }
    if (looksLikeMistypedIn(financials, amt, rawGoal.currency)) { setLbpConfirm({ dashGoalId, storedId, amount: amt, currency: rawGoal.currency }); return; } // 9-N phase 4b
    commitPay(dashGoalId, storedId, amt);
  }

  function commitPay(dashGoalId: number, storedId: string, amt: number) {
    const rawGoal = storedGoal(storedId);
    if (!rawGoal) return;

    const { cardId, cardLabel } = cardRef(financials.cards, payMethod, payCardId);
    // AUD-05: shared with InputPanel.tsx's contributeToGoal -- one
    // implementation of "what happens when you contribute to a goal," not
    // two independently maintained copies (2334ea9 already proved that
    // split lets a real bug land on only one side).
    const result = applyGoalContribution(financials.goals, rawGoal.id, amt, lbpRate, {
      paymentMethod: payMethod, cardId, cardLabel,
      paymentNote: payMethod === "other" && payOtherNote.trim() ? payOtherNote.trim() : undefined,
      date: payDate || todayISO(),
    }, financials.transactions);
    if (!result) return;
    onChange({ ...financials, goals: result.goals, transactions: [result.transaction, ...(financials.transactions ?? [])] });
    setPaySuccess(dashGoalId);
    setPayGoalId(null);
    setPayAmt("");
    setPayMethod("cash"); setPayCardId(null); setPayOtherNote("");
    setPayDate(todayISO());
    setTimeout(() => setPaySuccess(null), 3000);
  }

  function editGoal(storedId: string) {
    const rawGoal = storedGoal(storedId);
    if (!rawGoal) return;
    onEdit(rawGoal.id);
  }

  // Pausing excludes the goal from the health score's goal-pace average and
  // Projections' funding plan while keeping it (and its saved amount) around
  // for history -- resuming is fully reversible. See computeDashboard.ts's
  // goalScores / ProjectionsScreen's openGoals for where paused is read.
  function togglePause(storedId: string) {
    const rawGoal = storedGoal(storedId);
    if (!rawGoal) return;
    onChange({
      ...financials,
      goals: financials.goals.map((g) =>
        g.id !== rawGoal.id ? g : edited({ ...g, pausedAt: g.pausedAt ? undefined : new Date().toISOString() })
      ),
    });
  }

  const healthGoalComponent = dashData.health.components.find((c) => c.key === "goals");

  return (
    <main className="min-h-screen px-4 py-8 md:px-10" style={{ background: T.ink }}>
      <div className="max-w-3xl mx-auto space-y-6">

        {/* Header */}
        <div className="flex items-end justify-between gap-4 flex-wrap">
          <div>
            <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>ESSA</p>
            <h1 className="text-3xl mt-1" style={SERIF}>Goals</h1>
          </div>
          {totalPaidThisMonth > 0 && (
            <div className="rounded-xl px-4 py-2.5 flex items-center gap-2" style={{ background: T.jade + "18", border: `1px solid ${T.jade}35` }}>
              <span className="text-lg">🔥</span>
              <div>
                <p className="text-xs font-semibold" style={{ color: T.jade }}>{money(totalPaidThisMonth)} paid toward goals this {noun}</p>
                <p className="text-[10px]" style={{ color: T.mute }}>{goalTxThisMonth.length} payment{goalTxThisMonth.length !== 1 ? "s" : ""} logged</p>
              </div>
            </div>
          )}
        </div>

        {/* Health score for goals -- weight 0 means "not counted this month"
            (no active goals to measure a pace against, see
            computeDashboard.ts), not a real 0/100 score. Showing a number
            there -- especially in alarm-red -- would fabricate a
            measurement that doesn't exist. */}
        {healthGoalComponent && (
          <div className="rounded-2xl px-5 py-4 flex items-center justify-between gap-4" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
            <div>
              <p className="text-xs uppercase tracking-widest font-semibold" style={{ color: T.mute }}>Goal momentum · health impact</p>
              <p className="text-sm mt-1" style={{ color: T.mute }}>{healthGoalComponent.detail}</p>
            </div>
            {healthGoalComponent.weight > 0 && (
              <div className="text-right flex-shrink-0">
                <p className="text-2xl font-bold tabular-nums" style={{ color: healthGoalComponent.score >= 70 ? T.jade : healthGoalComponent.score >= 40 ? T.brass : T.coral }}>
                  {healthGoalComponent.score}
                </p>
                <p className="text-[10px]" style={{ color: T.mute }}>/ 100</p>
              </div>
            )}
          </div>
        )}

        <NotCountedLine names={dashData.notCounted.goals} className="text-sm" />
        {goals.length === 0 ? (
          <div className="text-center py-20">
            <p className="text-2xl mb-2">🎯</p>
            <p className="text-sm" style={{ color: T.mute }}>No goals yet. Add one in My Finances.</p>
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2">
            {goals.map((g) => {
              // TODO 152, PR B (M3): a goal with its target or saved figure missing: what's saved (when it's there) and its
              // line, Edit and pause; no ring, percent, pace, badge or payment until it's edited.
              if (g.missing) return (
                <div key={g.id} className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <p className="text-base font-medium leading-snug" style={{ color: T.text }}>{g.emoji} {g.name}</p>
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      <button
                        onClick={() => editGoal(g.storedId)}
                        aria-label="Edit goal"
                        className="text-[10px] px-1.5 py-0.5 rounded transition-all glyph-hover"
                        style={{ color: T.mute, border: `1px solid ${T.brass}40` }}
                      >✎</button>
                      <button
                        onClick={() => togglePause(g.storedId)}
                        aria-label={g.paused ? "Resume goal" : "Pause goal"}
                        title={g.paused ? "Resume this goal" : "Pause this goal — won't count toward pace/score until resumed"}
                        className="text-[10px] px-2 py-0.5 rounded-full whitespace-nowrap transition-all"
                        style={{ border: `1px solid ${T.mute}50`, color: T.mute }}
                      >
                        {g.paused ? "▶ resume" : "⏸ pause"}
                      </button>
                    </div>
                  </div>
                  {g.currentAmount !== null && (
                    <div className="mb-2">
                      <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>Saved</p>
                      <p className="text-xl font-medium tabular-nums" style={{ ...SERIF, color: T.text }}>{fmtCur(g.currentAmount, g.currency)}</p>
                    </div>
                  )}
                  <MissingRowLine text={MISSING_EDIT} className="text-sm" />
                </div>
              );
              const pct      = g.projection.pctComplete;
              const color    = g.projection.onTrack ? T.jade : T.brass;
              const r        = 38;
              const circ     = 2 * Math.PI * r;
              const dash     = (pct / 100) * circ;
              const isPaying = payGoalId === g.id;
              const isSuccess = paySuccess === g.id;
              const remaining = Math.max(0, orZero(g.targetAmount) - orZero(g.currentAmount)); // both there (missing returned above)
              const suggested = g.projection.requiredMonthly;
              const quickAmts = [
                Math.round(suggested * 0.5 / 5) * 5,
                Math.round(suggested / 5) * 5,
                Math.round(suggested * 1.5 / 5) * 5,
              ].filter((v, i, a) => v > 0 && a.indexOf(v) === i);

              return (
                <div
                  key={g.id}
                  className="rounded-2xl overflow-hidden"
                  style={{
                    background: T.panel,
                    border: `1px solid ${isSuccess ? T.jade : T.line}`,
                    // Item 1 (session 59): no fade when paused (every text kept at 4.5:1); the "paused" pill says it.
                    transition: "border-color 0.4s",
                  }}
                >
                  <div className="p-5">
                    {/* Title + badge */}
                    <div className="flex items-start justify-between gap-2 mb-5">
                      <p className="text-base font-medium leading-snug" style={{ color: T.text }}>
                        {g.emoji} {g.name}
                        {g.achieved && <span className="ml-2 text-sm">✓</span>}
                      </p>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          onClick={() => editGoal(g.storedId)}
                          aria-label="Edit goal"
                          className="text-[10px] px-1.5 py-0.5 rounded transition-all glyph-hover"
                          style={{ color: T.mute, border: `1px solid ${T.brass}40` }}
                        >✎</button>
                        <button
                          onClick={() => togglePause(g.storedId)}
                          aria-label={g.paused ? "Resume goal" : "Pause goal"}
                          title={g.paused ? "Resume this goal" : "Pause this goal — won't count toward pace/score until resumed"}
                          className="text-[10px] px-2 py-0.5 rounded-full whitespace-nowrap transition-all"
                          style={{ border: `1px solid ${T.mute}50`, color: T.mute }}
                        >
                          {g.paused ? "▶ resume" : "⏸ pause"}
                        </button>
                        <span
                          className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full whitespace-nowrap"
                          style={{ border: `1px solid ${g.paused ? T.mute : color}`, color: g.paused ? T.mute : color }}
                        >
                          {g.paused ? "paused" : g.achieved ? "achieved!" : g.projection.onTrack ? "on pace" : "behind pace"}
                        </span>
                      </div>
                    </div>

                    {/* Ring + numbers */}
                    <div className="flex items-center gap-5">
                      <div className="relative w-24 h-24 flex-shrink-0">
                        <svg viewBox="0 0 100 100" className="w-full h-full" style={{ transform: "rotate(-90deg)" }}>
                          <circle cx="50" cy="50" r={r} fill="none" stroke={T.line} strokeWidth="10" />
                          <circle cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth="10" strokeLinecap="round"
                            strokeDasharray={`${dash} ${circ - dash}`}
                            style={{ transition: "stroke-dasharray 0.8s ease" }}
                          />
                        </svg>
                        <div className="absolute inset-0 flex items-center justify-center">
                          <span className="text-sm font-bold tabular-nums" style={{ color: T.text }}>{pct}%</span>
                        </div>
                      </div>
                      <div className="space-y-2 flex-1 min-w-0">
                        <div>
                          <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>Saved</p>
                          <p className="text-xl font-medium tabular-nums" style={{ ...SERIF, color: T.text }}>{fmtCur(g.currentAmount, g.currency)}</p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>Target</p>
                          <p className="text-sm tabular-nums" style={{ color: T.mute }}>{fmtCur(g.targetAmount, g.currency)}</p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>Left</p>
                          <p className="text-sm tabular-nums font-medium" style={{ color: remaining > 0 ? T.brass : T.jade }}>{fmtCur(remaining, g.currency)}</p>
                        </div>
                      </div>
                    </div>

                    {/* Progress bar */}
                    <div className="mt-4 h-1.5 rounded-full overflow-hidden" style={{ background: T.line }}>
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${Math.min(100, pct)}%`, background: color, transition: "width 0.8s ease" }}
                      />
                    </div>

                    {/* TODO 152, PR B3a: the entries left out of what's saved. */}
                    <NotCountedLine names={g.leftOut} className="text-xs mt-3" />

                    {/* Timeline row. TODO 155 (owner, 2026-12-10): an achieved goal, paused or not, has no schedule: one
                        sentence says when it was achieved, never an invented date (lib/goalAchieved.ts). */}
                    <div className="mt-3 flex flex-wrap gap-x-4 text-xs" style={{ color: T.mute }}>
                      {g.achievedWhen ? <span>{achievedSentence(g.achievedWhen)}</span> : <>
                        {/* TODO 152 (owner, 2026-12-03): at its target with an entry left out, what to fix, not "$0.00/mo needed". */}
                        {g.leftOut.length > 0 && suggested === 0
                          ? <span style={{ color: T.text }}>{goalFixSentence(g.leftOut)}</span>
                          : <span><span style={{ color }}>{fmtCur(suggested, g.currency)}/mo</span> needed</span>}
                        <span>{g.projection.monthsRemaining} mo left</span>
                        <span>by {g.projection.targetDateDisplay}</span>
                      </>}
                    </div>
                  </div>

                  {/* Payment section (Phase 2.8.3: shown until the goal is achieved, the one rule) */}
                  {!g.achieved && (
                    <div style={{ borderTop: `1px solid ${T.line}` }}>
                      {isSuccess ? (
                        <div className="px-5 py-3 flex items-center gap-2" style={{ background: T.jade + "14" }}>
                          <span>✓</span>
                          <p className="text-xs font-medium" style={{ color: T.jade }}>Payment added, great work!</p>
                        </div>
                      ) : !isPaying ? (
                        <button
                          onClick={() => { setPayGoalId(g.id); setPayAmt(""); setPayDate(todayISO()); }}
                          className="w-full px-5 py-3 text-xs font-semibold text-left flex items-center gap-2 transition-all"
                          style={{ color: T.jade }}
                        >
                          <span className="text-base">＋</span> Add payment
                        </button>
                      ) : (
                        <div className="px-5 py-4 space-y-3" style={{ background: T.panelSoft }}>
                          <p className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.jade }}>Add payment</p>

                          {/* Quick amounts */}
                          {quickAmts.length > 0 && (
                            <div className="flex gap-2 flex-wrap">
                              {quickAmts.map((qa) => (
                                <button
                                  key={qa}
                                  onClick={() => setPayAmt(String(qa))}
                                  className="px-3 py-1.5 rounded-lg text-xs font-medium transition-all"
                                  style={{
                                    background: payAmt === String(qa) ? T.jade + "22" : T.ink,
                                    border: `1px solid ${payAmt === String(qa) ? T.jade : T.line}`,
                                    color: payAmt === String(qa) ? T.jade : T.mute,
                                  }}
                                >
                                  {fmtCur(qa, g.currency)}
                                </button>
                              ))}
                              <button
                                onClick={() => setPayAmt(String(suggested))}
                                className="px-3 py-1.5 rounded-lg text-xs font-medium transition-all"
                                style={{
                                  background: payAmt === String(suggested) ? T.jade + "22" : T.jade + "10",
                                  border: `1px solid ${T.jade}50`,
                                  color: T.jade,
                                }}
                              >
                                {fmtCur(suggested, g.currency)} target
                              </button>
                            </div>
                          )}

                          {/* Custom amount */}
                          <div className="flex gap-2">
                            {/* D-f: the money field, as My Finances' "Add to this goal"; Enter still pays (keys bubble here). */}
                            <div className="flex-1 min-w-0" onKeyDown={(e) => e.key === "Enter" && pay(g.id, g.storedId)}>
                              <MoneyInput
                                value={payAmt}
                                onChange={setPayAmt}
                                placeholder={`Custom amount (${currencySign(g.currency)})`}
                                max={moneyMaxFor(g.currency, lbpRate, financials.rates)}
                                style={{ background: T.ink, fontVariantNumeric: "tabular-nums" }}
                              />
                            </div>
                            <button
                              onClick={() => pay(g.id, g.storedId)}
                              disabled={!((parseAmount(payAmt) ?? 0) > 0) || overLimit(payAmt, moneyMaxFor(g.currency, lbpRate)) /* TODO 152, PR C (M9) */}
                              className="px-4 py-2 rounded-xl text-xs font-bold transition-all hover:opacity-90 disabled:opacity-40"
                              style={{ background: T.jade, color: T.ink }}
                            >
                              Pay
                            </button>
                            <button
                              onClick={() => { setPayGoalId(null); setPayAmt(""); }}
                              aria-label="Cancel contribution"
                              className="px-3 py-2 rounded-xl text-xs transition-all"
                              style={{ color: T.mute }}
                            >
                              ✕
                            </button>
                          </div>
                          <div>
                            <Label htmlFor={`goals-pay-date-${g.id}`}>Date paid</Label>
                            <DateFieldDMY id={`goals-pay-date-${g.id}`} value={payDate} onChange={setPayDate} />
                            <FutureDateNote date={payDate} />
                          </div>
                          <PaymentMethodPicker
                            value={payMethod}
                            onChange={setPayMethod}
                            cardId={payCardId}
                            onCardIdChange={setPayCardId}
                            otherNote={payOtherNote}
                            onOtherNoteChange={setPayOtherNote}
                            cards={financials.cards}
                            onSaveCard={saveCard}
                          />
                          <p className="text-[10px]" style={{ color: T.mute }}>
                            Logged as a Savings transaction · boosts your financial health score
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      {lbpConfirm && (
        <LbpMistypeDialog
          amount={lbpConfirm.amount}
          currency={lbpConfirm.currency}
          forGoal
          closeOnEscape
          onFix={() => setLbpConfirm(null)}
          onSave={() => { const c = lbpConfirm; setLbpConfirm(null); commitPay(c.dashGoalId, c.storedId, c.amount); }}
        />
      )}
    </main>
  );
}
