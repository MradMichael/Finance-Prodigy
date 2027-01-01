"use client";

import { useRef } from "react";
import { useTheme } from "../contexts/ThemeContext";
import type { BackupChoice } from "../lib/syncService";
import { backupPrivacy, EARLIER_COPY } from "../lib/backupWords";
import { useDialogFocus } from "./useDialogFocus";

/**
 * The load-time backup choice for an account that has not made one (audit
 * 2.4.153, opt-in sync part 3).
 *
 * EXISTING ACCOUNTS MUST NOT SILENTLY STOP, AND MUST NOT SILENTLY BE KEPT.
 * An account with a server copy is told that plainly and asked what happens
 * next -- keep backing up, stop and delete the copy, or stop and keep it. It
 * is asked on its next open, and until it answers nothing uploads (the part
 * 1 gate treats undecided as paused), so the upload neither continues behind
 * its back nor ends without its knowing. Two kinds of account come here with
 * a copy: one from before ESSA asked, and one whose record on this device
 * didn't open, so its choice went with it. The words hold for both.
 *
 * `hasServerCopy` is true if EITHER this device has synced before OR the
 * server reports a copy for this email. Either alone can be wrong -- a new
 * device has no local sync record; an offline check reports no copy -- and
 * the cost of the two errors is not symmetric: telling someone who has a
 * server copy that they have none would withhold the delete option. So the
 * prompt errs towards offering it.
 *
 * Blocking by design: no close button, no click-outside. The choice is the
 * point of the prompt.
 */

// Owner-approved (2026-10-07, session 3; drafted as session 2 item F): what "on" also does since
// SYNC-1 step 3, in the privacy page's approved sentence, verbatim.
const FETCH_ON_OPEN =
  "With backup on, each of your devices also fetches the copy when you open or return to ESSA, and combines it with what it already has.";

export default function SyncChoicePrompt({ hasServerCopy, encrypts, busy, onChoose }: {
  hasServerCopy: boolean;
  /** Whether this device encrypts what it uploads; null while that's being looked up. */
  encrypts: boolean | null;
  busy: boolean;
  onChoose: (choice: BackupChoice) => void;
}) {
  const T = useTheme();
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef); // A11Y-02: it was 21 Tab presses in, behind the page
  const btn = (label: string, choice: BackupChoice, primary = false, danger = false) => (
    <button
      disabled={busy}
      onClick={() => onChoose(choice)}
      className="w-full px-4 py-2.5 rounded-xl text-sm text-start transition-all disabled:opacity-50"
      style={primary
        ? { background: T.jade, color: T.ink, fontWeight: 600 }
        : danger
          ? { color: T.coral, border: `1px solid ${T.coral}60` }
          : { color: T.text, border: `1px solid ${T.line}` }}
    >
      {label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.6)" }}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sync-choice-title"
        className="w-full max-w-md rounded-2xl p-6 shadow-2xl space-y-4"
        style={{ background: T.panel, border: `1px solid ${T.line}` }}
      >
        <h2 id="sync-choice-title" className="text-lg" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>
          {hasServerCopy ? "Keep backing up to ESSA's server?" : "Back up to ESSA's server?"}
        </h2>

        {hasServerCopy ? (
          <p className="text-sm leading-relaxed" style={{ color: T.mute }}>
            ESSA&apos;s server has a copy of your data, but this device has no record of you choosing backup, so
            backup is paused until you choose. The server copy lets you
            sign in and restore on another device. {backupPrivacy(encrypts)} If the copy there now {EARLIER_COPY}{" "}
            {FETCH_ON_OPEN}
          </p>
        ) : (
          <p className="text-sm leading-relaxed" style={{ color: T.mute }}>
            ESSA can keep a copy of your data on its server so you can sign in and restore it on another device.
            It is off unless you turn it on. {backupPrivacy(encrypts)} {FETCH_ON_OPEN}
          </p>
        )}

        <p className="text-xs leading-relaxed" style={{ color: T.mute }}>
          With backup off and no copy left on the server, your data stays in this browser only: you can&apos;t sign in
          on another device, and your recovery code only works on this device. You can change this later in Profile.
        </p>

        <div className="space-y-2">
          {hasServerCopy ? (
            <>
              {btn("Keep backing up", "on", true)}
              {btn("Stop, and delete the copy on the server", "off-delete", false, true)}
              {btn("Stop, but keep the existing copy (it will stop updating)", "off-keep")}
            </>
          ) : (
            <>
              {btn("Turn backup on", "on", true)}
              {btn("Keep it off", "off-keep")}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
