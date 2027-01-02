"use client";

import { useLayoutEffect, useRef } from "react";
import { useDialogFocus } from "./useDialogFocus";
import { useBack } from "./useDismiss";
import { useTheme } from "../contexts/ThemeContext";
import { SIGN_OUT } from "../lib/signOutBackup";

/**
 * What the dialog says: B-S1 while backing up; B-S3 when it couldn't; B-S7 when an upload landed after that (TODO 149,
 * F1); B-S8 when the server refused this device's password (F2, F3).
 */
export type SignOutPhase = "backing" | "failed" | "backedUp" | "refused";

const SAYS = { backing: "backingUp", failed: "failed", backedUp: "backedUp", refused: "refused" } as const satisfies Record<SignOutPhase, keyof typeof SIGN_OUT>;

/**
 * TODO 142 (plan B, owner-approved): while a sign-out backs up the last changes, and when it couldn't. Its words are
 * the owner's (B-S1 to B-S8). It blocks the page as every dialog does (TODO 144). Escape, a tap outside and Back do
 * what "Stay signed in" does, at every stage.
 *
 * TODO 149: what it says is its status region, so a screen reader hears it change. "Sign out now" keeps its place in
 * the page whatever it says (in B-S7 it's "Sign out", the main button; in B-S8, "Sign out now", the main button), so
 * a focus on it stays; when "Try again" goes, a focus on it goes to the dialog, so it isn't lost.
 */
export default function SignOutDialog({ phase, onSignOutNow, onTryAgain, onStay }: {
  phase: SignOutPhase;
  onSignOutNow: () => void;
  onTryAgain: () => void;
  onStay: () => void;
}) {
  const T = useTheme();
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref, true, onStay);
  useBack(onStay);
  const was = useRef(phase);
  useLayoutEffect(() => {
    if (was.current === phase) return;
    was.current = phase;
    const dialog = ref.current;
    if (dialog && !dialog.contains(document.activeElement)) dialog.focus();
  }, [phase]);
  const main = { background: T.jade, color: T.ink };
  const other = { background: T.panelSoft, color: T.text, border: `1px solid ${T.line}` };
  const shape = "w-full py-2.5 rounded-xl text-sm font-semibold hover:opacity-90";
  const backing = phase === "backing";
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.6)" }}
      onClick={(e) => { if (e.target === e.currentTarget) onStay(); }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sign-out-says"
        className="w-full max-w-sm rounded-2xl p-6 shadow-2xl"
        style={{ background: T.panel, border: `1px solid ${T.line}` }}
      >
        <p id="sign-out-says" role="status" className="text-sm mb-5" style={{ color: T.text }}>{SIGN_OUT[SAYS[phase]]}</p>
        <div className="flex flex-col gap-2">
          {phase === "failed" && <button key="again" onClick={() => { ref.current?.focus(); onTryAgain(); }} className={shape} style={main}>{SIGN_OUT.tryAgain}</button>}
          <button
            key="now"
            onClick={onSignOutNow}
            aria-describedby={backing ? "sign-out-if-now" : undefined}
            className={shape}
            style={phase === "backedUp" || phase === "refused" ? main : other}
          >
            {phase === "backedUp" ? SIGN_OUT.signOut : SIGN_OUT.signOutNow}
          </button>
          {!backing && <button key="stay" onClick={onStay} className={shape} style={other}>{SIGN_OUT.stay}</button>}
          {backing && <p id="sign-out-if-now" className="text-xs" style={{ color: T.mute }}>{SIGN_OUT.ifNow}</p>}
        </div>
      </div>
    </div>
  );
}
