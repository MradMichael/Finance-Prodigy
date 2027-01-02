"use client";

import { useEffect, useState } from "react";
import { useTheme } from "../contexts/ThemeContext";
import { WEEK_RULE, weekRuleBrowser } from "../lib/weekRule";
import { later, said } from "../lib/words";

// PWA P3, owner-approved wording (2026-11-05). Each line reports the browser's own answer.
export const STORAGE_HEADING = later("Storage on this device");
export const STORAGE_KEPT = later("Your browser has agreed to keep ESSA's data on this device even when space runs low. Clearing site data or uninstalling still removes it.");
export const STORAGE_NOT_YET = later("This browser may clear ESSA's data from this device if it runs low on space. Keeping backup on, or downloading your data, is what protects it.");
export const STORAGE_DECLINED = later("This browser said no. It may still clear ESSA's data if it runs low on space. Keeping backup on, or downloading your data, is what protects it.");
export const STORAGE_UNSUPPORTED = later("This browser doesn't say whether it keeps ESSA's data. Keeping backup on, or downloading your data, is what protects it.");
export const STORAGE_ASK = later("Ask this browser to keep it");

type State = "checking" | "kept" | "notYet" | "asking" | "declined" | "unsupported";

/**
 * PWA P3 (owner-approved, 2026-11-05): what this browser says about keeping ESSA's data when space runs low
 * (navigator.storage.persisted()), and a button that asks it to (persist()). Never asked on its own: Firefox
 * answers persist() with a permission prompt, and the owner ruled out popups. What it can't undo: a "yes" stays
 * with the browser; only clearing site data takes it back.
 */
export default function StorageKeep() {
  const T = useTheme();
  const [state, setState] = useState<State>("checking");
  // Safari and its kin delete a site's data after 7 days away, whatever this browser answers above (lib/weekRule.ts).
  const [weekRule, setWeekRule] = useState<string | null>(null);
  useEffect(() => { setWeekRule(weekRuleBrowser()); }, []);

  useEffect(() => {
    let live = true;
    const s = typeof navigator !== "undefined" ? navigator.storage : undefined;
    if (!s || typeof s.persisted !== "function" || typeof s.persist !== "function") { setState("unsupported"); return; }
    s.persisted().then((kept) => { if (live) setState(kept ? "kept" : "notYet"); }, () => { if (live) setState("unsupported"); });
    return () => { live = false; };
  }, []);

  async function ask() {
    setState("asking");
    try {
      setState((await navigator.storage.persist()) ? "kept" : "declined");
    } catch {
      setState("unsupported");
    }
  }

  const line = state === "kept" ? STORAGE_KEPT
    : state === "notYet" || state === "asking" ? STORAGE_NOT_YET
    : state === "declined" ? STORAGE_DECLINED
    : state === "unsupported" ? STORAGE_UNSUPPORTED
    : "";

  return (
    <div className="space-y-2 pt-2" style={{ borderTop: `1px solid ${T.line}` }}>
      <h3 className="text-xs font-semibold" style={{ color: T.text }}>{said(STORAGE_HEADING)}</h3>
      <p role="status" className="text-xs leading-relaxed" style={{ color: T.mute }}>{said(line)}</p>
      {weekRule && <p className="text-xs leading-relaxed" style={{ color: T.mute }}>{WEEK_RULE.storage(weekRule)}</p>}
      {(state === "notYet" || state === "asking") && (
        <button
          onClick={ask}
          disabled={state === "asking"}
          className="px-4 py-2 rounded-xl text-xs font-semibold transition-all hover:opacity-90 disabled:opacity-50"
          style={{ background: T.line, color: T.text }}
        >
          {said(STORAGE_ASK)}
        </button>
      )}
    </div>
  );
}
