"use client";

import { useTheme } from "../../contexts/ThemeContext";
import { todayISO } from "../../lib/localData";
import { t } from "../../lib/words";

/**
 * SESSION 47 PLANS item 5 (owner, session 47, LB1 question 2): a goal contribution dated in the future counts
 * toward its goal as soon as it's entered. This line says so, under the date, while the date is after today (the
 * device's local day, todayISO: TIME-02). It doesn't block the save and stores nothing. Wording approved by
 * the owner (session 52).
 */
export default function FutureDateNote({ date }: { date: string }) {
  const T = useTheme();
  if (!date || date <= todayISO()) return null;
  return (
    <p className="text-[11px] mt-1" style={{ color: T.brass }} aria-live="polite">
      {t("That date is in the future. It counts toward this goal now.")}
    </p>
  );
}
