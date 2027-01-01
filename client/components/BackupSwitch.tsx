"use client";

import { useState } from "react";
import { useTheme } from "../contexts/ThemeContext";
import type { BackupChoice } from "../lib/syncService";
import { backupPrivacy, EARLIER_COPY } from "../lib/backupWords";
import { t } from "../lib/words";

/**
 * The backup switch on Profile (audit 2.4.153, opt-in sync part 2).
 *
 * Off by default. Leaving it off has two real costs, and the switch states
 * both where the choice is made rather than in a help page: without a server
 * copy there is no signing in on a second device, and a recovery code only
 * works on the device that generated it -- both currently ride on the copy.
 *
 * Turning it off is a question, not an act: delete the copy on the server,
 * or keep it. Nothing is chosen until one of those is picked, and cancel
 * leaves backup on. What each answer DOES is applyBackupChoice's job; this
 * component only asks.
 */
export default function BackupSwitch({ on, encrypts, busy, onChoose }: {
  on: boolean;
  /** Whether this device encrypts what it uploads; null while that's being looked up. */
  encrypts: boolean | null;
  busy: boolean;
  onChoose: (choice: BackupChoice) => void;
}) {
  const T = useTheme();
  const [askingOff, setAskingOff] = useState(false);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <span id="backup-switch-label" className="text-sm" style={{ color: T.text }}>{t("Automatic backup to ESSA's server")}</span>
        <button
          role="switch"
          aria-checked={on}
          aria-labelledby="backup-switch-label"
          disabled={busy || askingOff}
          onClick={() => (on ? setAskingOff(true) : onChoose("on"))}
          className="relative w-11 h-6 rounded-full transition-colors flex-shrink-0 disabled:opacity-50"
          style={{ background: on ? T.jade : T.line }}
        >
          <span
            className="absolute top-0.5 w-5 h-5 rounded-full transition-all"
            style={{ insetInlineStart: on ? "1.375rem" : "0.125rem", background: T.panel }}
          />
        </button>
      </div>

      {on ? (
        <p className="text-xs leading-relaxed" style={{ color: T.mute }}>
          {t("On. Your data is copied to our server a few seconds after each change, so you can sign in and restore it on another device.")} {backupPrivacy(encrypts)}
        </p>
      ) : (
        <p className="text-xs leading-relaxed" style={{ color: T.mute }}>
          {/* LB0 (session 41): "off" is also the state after "keep the existing copy", which this
              switch can't tell apart, so the text holds for both (was "Your data stays in this
              browser only", false while a kept copy is on the server). */}
          {t("Off. Nothing is uploaded from this device. If you kept the existing copy, it stays on our server without updating.")} {EARLIER_COPY.kept}{" "}
          {t("Without a server copy you can't sign in on another device, and your recovery code only works on this device. Download my data (below) is the way to keep your own backup.")}
        </p>
      )}

      {askingOff && (
        <div className="rounded-xl p-3 space-y-2" style={{ background: T.ink, border: `1px solid ${T.line}` }}>
          <p className="text-xs" style={{ color: T.text }}>{t("Turn off automatic backup. What should happen to the copy already on our server?")}</p>
          <div className="flex flex-col gap-2">
            <button
              onClick={() => { setAskingOff(false); onChoose("off-delete"); }}
              className="px-3 py-2 rounded-lg text-xs font-semibold text-start"
              style={{ background: T.coral, color: T.ink }}
            >
              {t("Turn off and delete the server copy")}
            </button>
            <button
              onClick={() => { setAskingOff(false); onChoose("off-keep"); }}
              className="px-3 py-2 rounded-lg text-xs text-start"
              style={{ color: T.text, border: `1px solid ${T.line}` }}
            >
              {t("Turn off, keep the existing copy (it will stop updating)")}
            </button>
            <button
              onClick={() => setAskingOff(false)}
              className="px-3 py-1.5 rounded-lg text-xs text-start"
              style={{ color: T.mute }}
            >
              {t("Cancel")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
