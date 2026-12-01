"use client";

import { useRef } from "react";
import { useDialogFocus } from "./useDialogFocus";
import { useBack } from "./useDismiss";
import { useTheme } from "../contexts/ThemeContext";
import { SIGN_OUT } from "../lib/signOutBackup";

/**
 * TODO 142 (plan B, owner-approved): while a sign-out backs up the last changes, and when it couldn't. Its words are
 * the owner's (B-S1 to B-S6). It blocks the page as every dialog does (TODO 144). Escape, a tap outside and Back do
 * what "Stay signed in" does.
 */
export default function SignOutDialog({ failed, onSignOutNow, onTryAgain, onStay }: {
  failed: boolean;
  onSignOutNow: () => void;
  onTryAgain: () => void;
  onStay: () => void;
}) {
  const T = useTheme();
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref, true, onStay);
  useBack(onStay);
  const main = { background: T.jade, color: T.ink };
  const other = { background: T.panelSoft, color: T.text, border: `1px solid ${T.line}` };
  const shape = "w-full py-2.5 rounded-xl text-sm font-semibold hover:opacity-90";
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
        <p id="sign-out-says" role="status" className="text-sm mb-5" style={{ color: T.text }}>{failed ? SIGN_OUT.failed : SIGN_OUT.backingUp}</p>
        <div className="flex flex-col gap-2">
          {failed && <button key="again" onClick={() => { ref.current?.focus(); onTryAgain(); }} className={shape} style={main}>{SIGN_OUT.tryAgain}</button>}
          <button key="now" onClick={onSignOutNow} aria-describedby={failed ? undefined : "sign-out-if-now"} className={shape} style={other}>{SIGN_OUT.signOutNow}</button>
          {failed && <button key="stay" onClick={onStay} className={shape} style={other}>{SIGN_OUT.stay}</button>}
          {!failed && <p id="sign-out-if-now" className="text-xs" style={{ color: T.mute }}>{SIGN_OUT.ifNow}</p>}
        </div>
      </div>
    </div>
  );
}
