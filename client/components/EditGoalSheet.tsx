"use client";

import { useRef, useState } from "react";
import { useDialogFocus } from "./useDialogFocus";
import { useDismiss } from "./useDismiss";
import type { LocalFinancials, StoredGoal } from "../lib/localData";
import { moneyMaxFor, goalProgress, goalAchievement, goalRowsLeftOut, buildGoalCorrectionTx, roundMoney, edited, lbpRateOf, todayISO } from "../lib/localData";
import { currencySign } from "./screens/shared";
import { useTheme } from "../contexts/ThemeContext";
import { Label, FocusInput, MoneyInput, DateFieldDMY } from "./form/Primitives";
import { useTypedField, elsewhere, elsewhereId, describedBy, ElsewhereLine, named } from "./form/typedField";
import { parseAmount, overLimit } from "../lib/amount";
import KeptInSelect from "./form/KeptInSelect";
import { KEPT_IN, keptInSaid } from "../lib/keptIn";
import { t } from "../lib/words";

/**
 * Shared edit surface for a goal -- opened from InputPanel's Manage tab and
 * from GoalsScreen alike (usability backlog, 2026-08-29; see EditDebtSheet's
 * own comment for why this isn't an independent implementation per screen).
 * Ported verbatim from InputPanel's former inline edit-goal form.
 *
 * TODO 151 (owner-approved 2026-12-07): Edit asset's rule, field by field (components/form/typedField.tsx). An untouched
 * box shows the goal as it is now (`goal` is the page's current one); Save writes only the fields typed that differ from
 * the goal at Save, and with nothing changed writes nothing and stamps nothing. Saved becomes a correction only when typed,
 * against the progress at Save: captured at opening, an untouched Save cancelled a contribution another device added while
 * the sheet was open. A field typed here and also changed on another device says so under it (Q1).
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
  const max = moneyMaxFor(goal.currency, lbpRateOf(financials), financials.rates);
  const sign = currencySign(goal.currency);

  // TODO 152: a missing figure shows empty, never "null" or 0.
  const savedMissing = goal.openingAmount == null && goal.currentAmount === null;
  const progress = goalProgress(goal, financials);
  const name   = useTypedField(goal.name, (v) => v);
  const emoji  = useTypedField(goal.emoji, (v) => v);
  const target = useTypedField(goal.targetAmount, (v) => (v === null ? "" : String(v)));
  const saved  = useTypedField(savedMissing ? null : progress, (v) => (v === null ? "" : String(v)));
  const date   = useTypedField(goal.targetDate, (v) => v);
  const kept   = useTypedField({ in: goal.keptIn }, (v) => v); // boxed: absent (not said) and null (in no tracked balance) differ

  // What Save would write, field by field: undefined is no change.
  const nameNow = name.shown.trim();
  const emojiNow = emoji.shown || "🎯";
  const targetNow = parseAmount(target.shown);
  // Review fix 1 (owner, 2026-11-10): an empty or non-numeric "Saved" box is NO CHANGE (it read as 0 and wrote a correction
  // for minus everything saved). A typed 0 is still 0.
  const typedSaved = saved.typed === null ? null : parseAmount(saved.typed);
  const writes = {
    name: name.typed !== null && nameNow !== goal.name ? nameNow : undefined,
    emoji: emoji.typed !== null && emojiNow !== goal.emoji ? emojiNow : undefined,
    target: target.typed !== null && targetNow !== goal.targetAmount ? targetNow : undefined,
    // Plan H 5a: against the progress now; a goal not yet migrated edits its stored total, as before.
    saved: typedSaved !== null && (goal.openingAmount != null ? roundMoney(typedSaved - progress) !== 0 : typedSaved !== goal.currentAmount) ? typedSaved : undefined,
    date: date.typed !== null && date.typed !== goal.targetDate ? date.typed : undefined,
    kept: kept.typed !== null && kept.typed.in !== goal.keptIn ? kept.typed : undefined,
  };
  const lines = {
    name: name.clash(writes.name !== undefined) ? elsewhere.text(goal.name) : null,
    emoji: emoji.clash(writes.emoji !== undefined) ? elsewhere.emoji(goal.emoji) : null,
    target: target.clash(writes.target !== undefined) ? elsewhere.money(goal.targetAmount, goal.currency) : null,
    saved: saved.clash(writes.saved !== undefined) ? elsewhere.money(savedMissing ? null : progress, goal.currency) : null,
    date: date.clash(writes.date !== undefined) ? elsewhere.date(goal.targetDate) : null,
    kept: kept.clash(writes.kept !== undefined) ? elsewhere.choice(keptName(goal.keptIn)) : null,
  };

  function keptName(keptIn: StoredGoal["keptIn"]): string {
    if (!keptInSaid(financials, keptIn)) return KEPT_IN.unsaid;
    return financials.trackedBalances.find((b) => b.id === keptIn)?.name ?? KEPT_IN.apart;
  }

  // Owner, 2026-12-09: Save waits while the date is half-typed ("Finish the date to save." under it).
  const [dateUnfinished, setDateUnfinished] = useState(false);

  function save() {
    if (dateUnfinished) return;
    // target <= 0 would read as 100%/achieved everywhere else that displays
    // this goal -- a $0 target isn't a real goal, same guard the add-goal
    // form already applies.
    if (!nameNow || targetNow === null || targetNow <= 0 || !date.shown) return;
    if (Object.values(writes).every((w) => w === undefined)) { onClose(); return; } // nothing changed: nothing written, no edit time
    const migrated = goal.openingAmount != null;
    const correction = migrated && writes.saved !== undefined
      ? buildGoalCorrectionTx(goal, roundMoney(writes.saved - progress), { stated: writes.saved, base: progress })
      : null;
    const transactions = correction ? [correction, ...financials.transactions] : financials.transactions;
    update({
      goals: financials.goals.map((g) => {
        if (g.id !== goal.id) return g;
        const next = {
          ...g,
          ...(writes.name !== undefined ? { name: writes.name } : {}),
          ...(writes.emoji !== undefined ? { emoji: writes.emoji } : {}),
          ...(writes.target !== undefined ? { targetAmount: writes.target } : {}),
          ...(writes.date !== undefined ? { targetDate: writes.date } : {}),
          ...(writes.kept !== undefined ? { keptIn: writes.kept.in } : {}),
          ...(!migrated && writes.saved !== undefined ? { currentAmount: writes.saved } : {}),
        };
        // TODO 152, PR B3b (G2): achieved by the one rule (goalAchievement), on the goal as saved and its ledger with the
        // correction. While an entry feeding it is left out, or what's saved is missing, it isn't known: no stamp is added,
        // none is cleared.
        const unknown = (savedMissing && writes.saved === undefined) || goalRowsLeftOut(transactions, g.id).length > 0;
        // Review fix 2 (owner, 2026-11-10): the LOCAL day, as a contribution stamps it (TIME-02). toISOString() is
        // the UTC instant, and the screens show its first ten characters: a day early after local midnight east of UTC.
        // TODO 155, D2 (owner, 2026-12-10): today is stored only when this save is what makes the goal achieved. A goal
        // already achieved before it (met by its opening, say) keeps no date: a rename isn't the day it was met.
        const achievedNow = goalAchievement(next, { ...financials, transactions }).achieved;
        const achievedBefore = goalAchievement(g, financials).achieved;
        return edited({
          ...next,
          achievedAt: unknown ? g.achievedAt : achievedNow ? (g.achievedAt ?? (achievedBefore ? undefined : todayISO())) : undefined,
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
          <p id="edit-goal-title" className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.jade }}>{t("Edit goal")}</p>
          <button onClick={onClose} aria-label={t("Close")} className="text-lg leading-none" style={{ color: T.mute }}>✕</button>
        </div>

        <div className="space-y-2.5">
          {/* Owner, 2026-12-09: a row of narrow boxes says its lines full width under the row, each naming its field. */}
          <div>
          <div className="flex gap-2">
            <div style={{ width: 68 }}>
              <Label htmlFor="edit-goal-emoji">{t("Emoji")}</Label>
              <FocusInput id="edit-goal-emoji" value={emoji.shown} onChange={(e) => emoji.set(e.target.value)} aria-describedby={describedBy(lines.emoji && elsewhereId("edit-goal-emoji"))} />
            </div>
            <div className="flex-1">
              <Label htmlFor="edit-goal-name">{t("Name")}</Label>
              <FocusInput id="edit-goal-name" value={name.shown} onChange={(e) => name.set(e.target.value)} aria-describedby={describedBy(lines.name && elsewhereId("edit-goal-name"))} />
            </div>
          </div>
          <ElsewhereLine id={elsewhereId("edit-goal-emoji")} text={named(t("Emoji"), lines.emoji)} />
          <ElsewhereLine id={elsewhereId("edit-goal-name")} text={named(t("Name"), lines.name)} />
          </div>
          <div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="edit-goal-target">{t("Target ({currency})", { currency: sign })}</Label>
              <MoneyInput id="edit-goal-target" value={target.shown} onChange={target.set} placeholder="0" max={max} describedBy={describedBy(lines.target && elsewhereId("edit-goal-target"))} />
            </div>
            <div>
              <Label htmlFor="edit-goal-saved">{t("Saved ({currency})", { currency: sign })}</Label>
              <MoneyInput id="edit-goal-saved" value={saved.shown} onChange={saved.set} placeholder="0" max={max} describedBy={describedBy(lines.saved && elsewhereId("edit-goal-saved"))} />
            </div>
          </div>
          <ElsewhereLine id={elsewhereId("edit-goal-target")} text={named(t("Target"), lines.target)} />
          <ElsewhereLine id={elsewhereId("edit-goal-saved")} text={named(t("Saved"), lines.saved)} />
          </div>
          <div>
            <Label htmlFor="edit-goal-date">{t("Target date")}</Label>
            <DateFieldDMY id="edit-goal-date" value={date.shown} onChange={date.set} onTyping={date.touch} onUnfinished={setDateUnfinished} describedBy={describedBy(lines.date && elsewhereId("edit-goal-date"))} />
            <ElsewhereLine id={elsewhereId("edit-goal-date")} text={lines.date} />
          </div>
          <div>
            <KeptInSelect id="edit-goal-kept-in" label={<Label htmlFor="edit-goal-kept-in">{KEPT_IN.label}</Label>} value={kept.shown.in} financials={financials} onPick={(keptIn) => kept.set({ in: keptIn })} />
            <ElsewhereLine id={elsewhereId("edit-goal-kept-in")} text={lines.kept} />
          </div>
        </div>

        <div className="flex gap-2 mt-5">
          <button onClick={save} disabled={overLimit(target.shown, max) || overLimit(saved.shown, max) /* TODO 152, PR C (M9) */ || dateUnfinished} className="flex-1 px-3 py-2 rounded-xl text-sm font-semibold hover:opacity-90 disabled:opacity-40 disabled:pointer-events-none" style={{ background: T.jade, color: T.ink }}>{t("Save")}</button>
          <button onClick={onClose} className="px-3 py-2 rounded-xl text-sm" style={{ color: T.mute }}>{t("Cancel")}</button>
        </div>
      </div>
    </div>
  );
}
