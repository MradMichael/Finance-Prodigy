"use client";

// App plan item 4 (owner, 2026-12-12): Profile's switch for reminders on the phone (bills on their due day, payday,
// the export reminder). Only in the phone app. Turning on asks Android's permission to show notifications.
import { useState } from "react";
import { useTheme } from "../contexts/ThemeContext";
import { isAppBuild } from "../lib/appTarget";
import { phoneRemindersOn, setPhoneRemindersOn, cashNudgeOn, setCashNudgeOn } from "../lib/phoneReminders";
import { t } from "../lib/words";

export default function PhoneRemindersSetting({ userId }: { userId: string }) {
  const T = useTheme();
  const [on, setOn] = useState(() => phoneRemindersOn(userId));
  const [refused, setRefused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [nudge, setNudge] = useState(() => cashNudgeOn(userId));
  if (!isAppBuild()) return null;

  async function toggle() {
    setBusy(true);
    const now = await setPhoneRemindersOn(userId, !on);
    setRefused(!on && !now);
    setOn(now);
    setBusy(false);
  }

  return (
    <div className="rounded-2xl p-6 space-y-3" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>{t("Reminders on this phone")}</h2>
          <p className="text-xs mt-1" style={{ color: T.mute }}>{t("Bills on the day they're due, payday, and a reminder to download your data when backup is off. They show names, never amounts.")}</p>
        </div>
        <span className="text-xs font-semibold" style={{ color: on ? T.jade : T.mute }}>{on ? t("On") : t("Off")}</span>
      </div>
      {refused && (
        <p className="text-xs" style={{ color: T.coral }}>{t("The phone didn't allow notifications. You can allow them for ESSA in the phone's settings, then turn this on.")}</p>
      )}
      <button
        type="button" onClick={toggle} disabled={busy}
        className="w-full py-2.5 rounded-xl text-sm font-medium disabled:opacity-60"
        style={{ color: T.text, border: `1px solid ${T.line}`, minHeight: 44 }}
      >
        {on ? t("Turn off") : t("Turn on")}
      </button>
      {/* Quick cash logging (owner, 23 Dec 2026; docs/plans/quick-cash.md). Wording is a draft. */}
      {on && (
        <label className="flex items-center justify-between gap-4 pt-2" style={{ borderTop: `1px solid ${T.line}` }}>
          <span>
            <span className="block text-sm" style={{ color: T.text }}>{t("Evening nudge to log cash")}</span>
            <span className="block text-xs mt-0.5" style={{ color: T.mute }}>{t("At 8 PM: \"Spent any cash today?\" Skipped on a day you've already logged cash.")}</span>
          </span>
          <input
            type="checkbox" checked={nudge}
            onChange={(e) => setNudge(setCashNudgeOn(userId, e.target.checked))}
            style={{ width: 22, height: 22, accentColor: T.jade }}
          />
        </label>
      )}
    </div>
  );
}
