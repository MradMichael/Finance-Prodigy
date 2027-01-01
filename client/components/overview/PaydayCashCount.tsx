"use client";

// A cash count on payday (owner, 24 Dec 2026; docs/plans/payday-cash-count.md). Count cash opens Balance Check; Not now
// hides the card for the cycle on this device. Every sentence is a draft for the owner's word.
import { useEffect, useState } from "react";
import type { LocalFinancials } from "../../lib/localData";
import { paydayOf } from "../../lib/localData";
import { currentCycleKey } from "../../lib/period";
import { cashToCount, cashCountLine } from "../../lib/paydayCashCount";
import { useTheme } from "../../contexts/ThemeContext";
import { t } from "../../lib/words";

export const PAYDAY_CASH_COUNT_KEY = "essa_payday_cash_count_hidden";

export default function PaydayCashCount({ financials, onCount }: { financials: LocalFinancials; onCount: () => void }) {
  const T = useTheme();
  const now = new Date();
  const key = currentCycleKey(now, paydayOf(financials));
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    let h: string | null = null;
    try { h = localStorage.getItem(PAYDAY_CASH_COUNT_KEY); } catch { /* blocked: shown */ }
    setHidden(h === key);
  }, [key]);
  const names = cashToCount(financials, now);
  if (hidden || names.length === 0) return null;
  function notNow() {
    try { localStorage.setItem(PAYDAY_CASH_COUNT_KEY, key); } catch { /* blocked: it shows again next time */ }
    setHidden(true);
  }
  return (
    <section aria-label={t("Cash count")} className="rounded-2xl px-5 py-4" style={{ background: T.panel, border: `1px solid ${T.brass}` }}>
      <p className="text-sm" style={{ color: T.text }}>{cashCountLine(names)}</p>
      <div className="flex gap-3 mt-3">
        <button type="button" className="text-sm font-semibold px-4 rounded-xl hover:opacity-90" style={{ background: T.jade, color: T.ink, minHeight: 44 }} onClick={onCount}>{t("Count cash")}</button>
        <button type="button" className="text-xs underline" style={{ color: T.mute, minHeight: 44 }} onClick={notNow}>{t("Not now")}</button>
      </div>
    </section>
  );
}
