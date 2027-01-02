"use client";

import { useState, useRef } from "react";
import { useDialogFocus } from "./useDialogFocus";
import { useDismiss } from "./useDismiss";
import type { LocalFinancials, StoredAsset } from "../lib/localData";
import { moneyMaxFor, edited, lbpRateOf } from "../lib/localData";
import { currencySign } from "./screens/shared";
import { useTheme } from "../contexts/ThemeContext";
import { Label, FocusInput, MoneyInput } from "./form/Primitives";
import { parseAmount, overLimit, isMissing } from "../lib/amount";
import { t } from "../lib/words";

/** E2 (owner, 2026-12-01): the line under Value, A-S1. */
export const assetValueLine = () => t("What it's worth today. Past months' net worth stays as it was.");

/**
 * TODO 145 (owner-decided 2026-12-01: E1 (a), E2, E4): Edit for Other assets, opened from My Finances' Other Assets row. An
 * edit overwrites the value; each month's net worth is stored once, so past months keep theirs and this month's follows.
 *
 * Save writes only what was changed, compared with the asset as it is when Save is pressed (`asset` is the page's current
 * one): a figure another device brought while the sheet was open isn't put back (AUDIT 2.4.202), and with nothing changed
 * nothing is written and no edit time is stamped (an unchanged Save that stamps would beat a real edit made earlier on the
 * other device). The id, the dates, the currency (E4: not editable, as for goals and debts) and the rate kept with it don't
 * change. An empty or unreadable Value is no change, and the box shows the value again when left (as Edit debt's Balance,
 * TODO 147); a typed 0 is 0; past the box's limit Save is off until the box is cut (TODO 152, PR C). A value that's missing
 * (TODO 152) opens empty, and stays missing unless a figure is typed.
 */
export default function EditAssetSheet({
  asset, financials, onChange, onClose,
}: {
  asset: StoredAsset;
  financials: LocalFinancials;
  onChange: (updated: LocalFinancials) => void;
  onClose: () => void;
}) {
  const T = useTheme();
  const sheetRef = useRef<HTMLDivElement>(null);
  useDialogFocus(sheetRef, true, onClose); // A11Y-02, U8: Escape closes it
  const dismiss = useDismiss(sheetRef, onClose); // TODO 146: a tap outside and Back, while nothing has changed

  // null: untouched, so the box shows the asset as it is now (a merge's figure included).
  const [nameInput, setNameInput] = useState<string | null>(null);
  const [valueInput, setValueInput] = useState<string | null>(null);
  const shownValue = isMissing(asset.value) ? "" : String(asset.value);
  const max = moneyMaxFor(asset.currency, lbpRateOf(financials), financials.rates);
  const sign = currencySign(asset.currency);

  function save() {
    const name = (nameInput ?? asset.name).trim();
    if (!name) return;
    const typed = valueInput === null ? null : parseAmount(valueInput);
    const nameChanged = name !== asset.name;
    const valueChanged = typed !== null && typed !== asset.value;
    if (nameChanged || valueChanged) {
      onChange({
        ...financials,
        assets: (financials.assets ?? []).map((a) => (a.id !== asset.id ? a : edited({ ...a, ...(nameChanged ? { name } : {}), ...(valueChanged ? { value: typed } : {}) }))),
      });
    }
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
        aria-labelledby="edit-asset-title"
        className="w-full max-w-sm rounded-2xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto"
        style={{ background: T.panel, border: `1px solid ${T.line}` }}
      >
        <div className="flex items-center justify-between mb-4">
          <p id="edit-asset-title" className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.jade }}>{t("Edit asset")}</p>
          <button onClick={onClose} aria-label={t("Close")} className="text-lg leading-none" style={{ color: T.mute }}>✕</button>
        </div>

        <div className="space-y-2.5">
          <div>
            <Label htmlFor="edit-asset-name">{t("Name")}</Label>
            <FocusInput id="edit-asset-name" value={nameInput ?? asset.name} onChange={(e) => setNameInput(e.target.value)} />
          </div>
          {/* Left empty or unreadable, the box shows the value again: an empty box would read as a 0 that Save doesn't write. */}
          <div onBlur={() => { if (valueInput !== null && parseAmount(valueInput) === null) setValueInput(null); }}>
            <Label htmlFor="edit-asset-value">{t("Value ({currency})", { currency: sign })}</Label>
            <MoneyInput id="edit-asset-value" value={valueInput ?? shownValue} onChange={setValueInput} placeholder="0" max={max} describedBy="edit-asset-value-line" />
            <p id="edit-asset-value-line" className="text-[11px] mt-1.5 px-1" style={{ color: T.mute }}>{assetValueLine()}</p>
          </div>
        </div>

        <div className="flex gap-2 mt-5">
          <button onClick={save} disabled={overLimit(valueInput ?? "", max) /* TODO 152, PR C (M9) */} className="flex-1 px-3 py-2 rounded-xl text-sm font-semibold hover:opacity-90 disabled:opacity-40 disabled:pointer-events-none" style={{ background: T.jade, color: T.ink }}>{t("Save")}</button>
          <button onClick={onClose} className="px-3 py-2 rounded-xl text-sm" style={{ color: T.mute }}>{t("Cancel")}</button>
        </div>
      </div>
    </div>
  );
}
