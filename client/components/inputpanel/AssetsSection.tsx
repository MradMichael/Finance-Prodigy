"use client";

// InputPanel split, S6 (session 55): My Finances' Other Assets section, moved here line for line. The section's
// header (title and count) stays in InputPanel; a closed section doesn't build this at all.
import { useState } from "react";
import type { LocalFinancials, Currency } from "../../lib/localData";
import { deleteItem, kept30Days } from "../../lib/recentlyDeleted";
import { uid, withRate, lbpRateOf, edited, moneyMaxFor, ledgerCodes } from "../../lib/localData";
import { fmtCur } from "../screens/shared";
import { useTheme } from "../../contexts/ThemeContext";
import { Label, FocusInput, MoneyInput, PrimaryBtn, CurrencyToggle } from "../form/Primitives";
import { parseAmount, isMissing, overLimit } from "../../lib/amount";
import { missingEdit } from "../../lib/missing";
import { MissingRowLine } from "../MissingLines";
import { t } from "../../lib/words";

/** Other Assets: its form's state. InputPanel calls this, so the state lives there and what is typed survives closing the section, as before the move. */
export function useAssetsForm() {
  // Asset form
  const [aName,     setAName]     = useState("");
  const [aValue,    setAValue]    = useState("");
  const [aCurrency, setACurrency] = useState<Currency>("USD");
  return { aName, setAName, aValue, setAValue, aCurrency, setACurrency };
}

export default function AssetsSection({ financials, update, lbpRate, form, onEdit }: {
  financials: LocalFinancials;
  update: (patch: Partial<LocalFinancials>) => void;
  lbpRate: number;
  form: ReturnType<typeof useAssetsForm>;
  /** TODO 145: opens Edit asset (the page's shared sheet, as for debts and goals). */
  onEdit: (kind: "asset", id: string) => void;
}) {
  const T = useTheme();
  const { aName, setAName, aValue, setAValue, aCurrency, setACurrency } = form;

  const value = parseAmount(aValue);
  function addAsset() {
    if (!aName.trim() || value === null) return;
    const asset = {
      id: uid(), name: aName.trim(),
      value,
      currency: aCurrency,
      ...withRate(aCurrency, lbpRateOf(financials)),
      createdAt: new Date().toISOString(),
    };
    update({ assets: [...(financials.assets ?? []), edited(asset)] });
    setAName(""); setAValue(""); setACurrency("USD");
  }

  function deleteAsset(id: string) {
    if (!confirm(`${t("Remove this asset?")} ${kept30Days()}`)) return;
    update(deleteItem(financials, "assets", id));
  }

  return (
    <>
      <p className="text-xs" style={{ color: T.mute }}>
        {t("Anything besides goals and your safety net: a car, a brokerage account, crypto. Counted toward net worth.")}
      </p>
      {(financials.assets ?? []).length > 0 && (
        <div className="space-y-2">
          {(financials.assets ?? []).map((a) => (
            <div key={a.id} className="rounded-xl p-3 flex items-center justify-between gap-2" style={{ background: T.panelSoft, border: `1px solid ${T.line}` }}>
              <div>
                <p className="text-sm font-medium" style={{ color: T.text }}>{a.name}</p>
                {/* TODO 152, PR B (M2): the line for a row with Edit (TODO 145 added it; before, "remove it and add it again"). */}
                {isMissing(a.value) ? <MissingRowLine text={missingEdit()} /> : (
                <p className="text-xs tabular-nums" style={{ color: T.jade }}>
                  {fmtCur(a.value, a.currency)}
                </p>
                )}
              </div>
              <div className="flex gap-1 flex-shrink-0">
                {/* TODO 145: Edit, before Remove; a screen reader hears which asset. No hover fade (as "+add", TODO 133):
                    at 70% its brass fell to 4.09:1 in Ledger and 3.29:1 in Ivory. */}
                <button
                  onClick={() => onEdit("asset", a.id)}
                  aria-label={t("Edit {name}", { name: a.name })}
                  className="text-xs px-2 py-1 rounded-lg"
                  style={{ color: T.brass }}
                >
                  {t("Edit")}
                </button>
                <button
                  onClick={() => deleteAsset(a.id)}
                  className="text-xs px-2 py-1 rounded-lg transition-opacity"
                  style={{ color: T.coral }}
                >
                  {t("Remove")}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      <div
        className="rounded-xl p-4 space-y-3"
        style={{ background: T.ink, border: `1px solid ${T.line}` }}
      >
        <p className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.jade }}>
          {t("New asset")}
        </p>
        <div>
          <Label htmlFor="new-asset-name">{t("Name")}</Label>
          <FocusInput id="new-asset-name" value={aName} onChange={(e) => setAName(e.target.value)} placeholder={t("Car, brokerage account…")} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label htmlFor="new-asset-value">{t("Value")}</Label>
            <MoneyInput id="new-asset-value" value={aValue} onChange={setAValue} placeholder="0" max={moneyMaxFor(aCurrency, lbpRate, financials.rates)} />
          </div>
          <div>
            <Label>{t("Currency")}</Label>
            <CurrencyToggle value={aCurrency} onChange={setACurrency} codes={ledgerCodes(financials)} />
          </div>
        </div>
        <PrimaryBtn onClick={addAsset} color={T.jade} disabled={!aName.trim() || value === null || overLimit(aValue, moneyMaxFor(aCurrency, lbpRate, financials.rates))}>{t("+ Add asset")}</PrimaryBtn>
      </div>
    </>
  );
}
