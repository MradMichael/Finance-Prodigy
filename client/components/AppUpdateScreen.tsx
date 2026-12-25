"use client";
// App plan item 7 (2026-12-12): in the phone app, ESSA has stopped syncing because it's older than the data or than
// the server's minimum. This says so and opens Google Play (in ESSA Test, its own download page); "Not now" closes it for this visit, and Home's notice
// stays. Shown only in the app build (app/page.tsx).
import { useRef, useState } from "react";
import { useTheme } from "../contexts/ThemeContext";
import { useDialogFocus } from "./useDialogFocus";
import { updateUrl, updateWords, type SyncStop } from "../lib/appUpdate";

export default function AppUpdateScreen({ kind }: { kind: SyncStop }) {
  const T = useTheme();
  const [open, setOpen] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref, open, () => setOpen(false));
  if (!open) return null;
  const words = updateWords();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.6)" }}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-update-title"
        aria-describedby="app-update-text"
        className="w-full max-w-sm rounded-2xl p-6 shadow-2xl"
        style={{ background: T.panel, border: `1px solid ${T.line}` }}
      >
        <h2 id="app-update-title" className="text-base font-semibold mb-2" style={{ color: T.text }}>{words.title}</h2>
        <p id="app-update-text" className="text-sm mb-5" style={{ color: T.text }}>{words[kind]}</p>
        <div className="flex gap-2">
          <a href={updateUrl()} className="flex-1 text-center px-3 py-2 rounded-xl text-sm font-semibold hover:opacity-90" style={{ background: T.jade, color: T.ink }}>{words.open}</a>
          <button type="button" onClick={() => setOpen(false)} className="px-3 py-2 rounded-xl text-sm" style={{ color: T.mute }}>{words.later}</button>
        </div>
      </div>
    </div>
  );
}
