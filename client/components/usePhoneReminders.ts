"use client";

// App plan item 4 (owner, 2026-12-12): Home keeps the phone's reminders in step with the data. It plans a moment
// after the data last changed (a burst of edits schedules once) and replaces what the phone has scheduled. In the
// phone app only; syncPhoneReminders itself does nothing unless the person turned reminders on.
import { useEffect } from "react";
import { isAppBuild } from "../lib/appTarget";
import type { LocalFinancials } from "../lib/localData";
import { planPhoneReminders, syncPhoneReminders, cashNudgeOn, listenForCashNudgeTaps } from "../lib/phoneReminders";
import { lastExportKey, exportClockKey } from "../lib/exportReminder";

const SETTLE_MS = 1500;

export function usePhoneReminders(userId: string | null, data: LocalFinancials | null, backupOn: boolean): void {
  useEffect(() => {
    if (!isAppBuild() || !userId || !data) return;
    const t = setTimeout(() => {
      let lastExportAt: string | null = null, clockAt: string | null = null;
      try { lastExportAt = localStorage.getItem(lastExportKey(userId)); clockAt = localStorage.getItem(exportClockKey(userId)); } catch { /* none */ }
      void syncPhoneReminders(userId, planPhoneReminders({ data, now: new Date(), backupOff: !backupOn, lastExportAt, clockAt, cashNudge: cashNudgeOn(userId) }));
    }, SETTLE_MS);
    return () => clearTimeout(t);
  }, [userId, data, backupOn]);

  // Quick cash logging: a tap on the evening nudge opens the cash entry.
  useEffect(() => {
    if (!isAppBuild() || !userId) return;
    let stop: (() => void) | null = null, gone = false;
    void listenForCashNudgeTaps().then((s) => { if (gone) s(); else stop = s; });
    return () => { gone = true; stop?.(); };
  }, [userId]);
}
