"use client";

import { useState, useRef } from "react";
import { useDialogFocus } from "./useDialogFocus";
import { useDismiss } from "./useDismiss";
import type { LocalFinancials, StoredGoal } from "../lib/localData";
import { moneyMaxFor, goalProgress, goalAchievement, goalRowsLeftOut, buildGoalCorrectionTx, roundMoney, edited, lbpRateOf, todayISO } from "../lib/localData";
import { useTheme } from "../contexts/ThemeContext";
import { Label, FocusInput, MoneyInput, DateFieldDMY } from "./form/Primitives";
import { parseAmount, overLimit } from "../lib/amount";

/**
 * Shared edit surface for a goal -- opened from InputPanel's Manage tab and
 * from GoalsScreen alike (usability backlog, 2026-08-29; see EditDebtSheet's
 * own comment for why this isn't an independent implementation per screen).
 * Ported verbatim from InputPanel's former inline edit-goal form.
 */
export default function EditGoalSheet({
  goal, financials, onChange, onClose,
}: {
  goal: StoredGoal;
  financials: LocalFinancials;
  onChange: (updated: LocalFinancials) => void;
  onClose: () => void;
}) {
  const T = useTheme();
  const sheetRef = useRef<HTMLDivElement>(null);
  useDialogFocus(sheetRef, true, onClose); // A11Y-02: a named modal dialog, focus in and back; U8 (session 32): Escape closes it
  const dismiss = useDismiss(sheetRef, onClose); // TODO 146: a tap outside, and Back
  const update = (patch: Partial<LocalFinancials>) => onChange({ ...financials, ...patch });

  const [name,    setName]    = useState(goal.name);
  const [emoji,   setEmoji]   = useState(goal.emoji);
  // TODO 152: a missing figure starts empty, never "null" or 0.
  const savedMissing = goal.openingAmount == null && goal.currentAmount === null;
  const [target,  setTarget]  = useState(goal.targetAmount === null ? "" : String(goal.targetAmount));
  const [current, setCurrent] = useState(savedMissing ? "" : String(goalProgress(goal, financials)));
  const [date,    setDate]    = useState(goal.targetDate);

  function save() {
    const targetNum  = parseAmount(target);
    // target <= 0 would read as 100%/achieved everywhere else that displays
    // this goal -- a $0 target isn't a real goal, same guard the add-goal
    // form already applies.
    if (!name.trim() || targetNum === null || targetNum <= 0 || !date) return;
    // Plan H 5a: "saved so far" is computed. A different figure becomes a $0
    // correction row carrying the difference, not an edited total. (A goal
    // not yet migrated still edits its stored total, as before.)
    const migrated = goal.openingAmount != null;
    const progress = goalProgress(goal, financials);
    // Review fix 1 (owner, 2026-11-10): an empty or non-numeric "Saved" box is NO CHANGE, so it reads as what's
    // saved now. It used to read as 0 (`|| 0`): one cleared box and a Save wrote a correction for minus everything
    // saved and cleared the achieved stamp. A typed 0 is still 0.
    const typedSaved = parseAmount(current);
    // TODO 152: a missing stored total stays missing unless a figure is typed.
    const currentNum = typedSaved ?? (savedMissing ? null : progress);
    const delta = currentNum === null ? 0 : roundMoney(currentNum - progress); // only a goal not yet migrated can have none
    const correction = migrated && delta !== 0 ? buildGoalCorrectionTx(goal, delta, { stated: currentNum ?? progress, base: progress }) : null;
    const transactions = correction ? [correction, ...financials.transactions] : financials.transactions;
    update({
      goals: financials.goals.map((g) => {
        if (g.id !== goal.id) return g;
        const next = {
          ...g, name: name.trim(), emoji: emoji || "🎯",
          targetAmount: targetNum, targetDate: date, ...(migrated || currentNum === null ? {} : { currentAmount: currentNum }),
        };
        // TODO 152, PR B3b (G2): achieved by the one rule (goalAchievement), on the goal as saved and its ledger with the
        // correction. While an entry feeding it is left out, what's saved isn't known: no stamp is added, none is cleared.
        const unknown = currentNum === null || goalRowsLeftOut(transactions, g.id).length > 0;
        // Review fix 2 (owner, 2026-11-10): the LOCAL day, as a contribution stamps it (TIME-02). toISOString() is
        // the UTC instant, and the screens show its first ten characters: a day early after local midnight east of UTC.
        return edited({
          ...next,
          achievedAt: unknown ? g.achievedAt : goalAchievement(next, { ...financials, transactions }).achieved ? (g.achievedAt ?? todayISO()) : undefined,
        });
      }),
      ...(correction ? { transactions } : {}),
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
        aria-labelledby="edit-goal-title"
        className="w-full max-w-sm rounded-2xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto"
        style={{ background: T.panel, border: `1px solid ${T.line}` }}
      >
        <div className="flex items-center justify-between mb-4">
          <p id="edit-goal-title" className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.jade }}>Edit goal</p>
          <button onClick={onClose} aria-label="Close" className="text-lg leading-none" style={{ color: T.mute }}>✕</button>
        </div>

        <div className="space-y-2.5">
          <div className="flex gap-2">
            <div style={{ width: 68 }}>
              <Label htmlFor="edit-goal-emoji">Emoji</Label>
              <FocusInput id="edit-goal-emoji" value={emoji} onChange={(e) => setEmoji(e.target.value)} />
            </div>
            <div className="flex-1">
              <Label htmlFor="edit-goal-name">Name</Label>
              <FocusInput id="edit-goal-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div><Label htmlFor="edit-goal-target">Target ({goal.currency === "LBP" ? "L£" : "$"})</Label><MoneyInput id="edit-goal-target" value={target} onChange={setTarget} placeholder="0" max={moneyMaxFor(goal.currency, lbpRateOf(financials))} /></div>
            <div><Label htmlFor="edit-goal-saved">Saved ({goal.currency === "LBP" ? "L£" : "$"})</Label><MoneyInput id="edit-goal-saved" value={current} onChange={setCurrent} placeholder="0" max={moneyMaxFor(goal.currency, lbpRateOf(financials))} /></div>
          </div>
          <div>
            <Label htmlFor="edit-goal-date">Target date</Label>
            <DateFieldDMY id="edit-goal-date" value={date} onChange={setDate} />
          </div>
        </div>

        <div className="flex gap-2 mt-5">
          <button onClick={save} disabled={overLimit(target, moneyMaxFor(goal.currency, lbpRateOf(financials))) || overLimit(current, moneyMaxFor(goal.currency, lbpRateOf(financials))) /* TODO 152, PR C (M9) */} className="flex-1 px-3 py-2 rounded-xl text-sm font-semibold hover:opacity-90 disabled:opacity-40 disabled:pointer-events-none" style={{ background: T.jade, color: T.ink }}>Save</button>
          <button onClick={onClose} className="px-3 py-2 rounded-xl text-sm hover:opacity-70" style={{ color: T.mute }}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
