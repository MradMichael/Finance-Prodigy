"use client";

import { useEffect, useRef, type MouseEvent, type RefObject } from "react";
import { isTopDialog } from "./useDialogFocus";

// Not in TypeScript's DOM types yet; a browser without it (Safari) keeps its own Back.
interface CloseWatcherLike { onclose: (() => void) | null; destroy(): void }

/**
 * TODO 146 (AUDIT 2.4.196, owner-approved 2026-11-30): while mounted, Back (Android's button or gesture) runs
 * `onBack` and doesn't leave the page. No history entry is added.
 *
 * `cancel` isn't used: it can't be stopped a second time without a touch between (HTML standard, "request to
 * close a close watcher"), so a second Back would close. A Back closes the watcher instead, and a new one takes
 * its place at once: with none open, one more is always allowed, touch or no touch. What the Back means is
 * `onBack`'s to say. Measured in Edge, and Chrome's Android source read: 30 Backs of 30, no touch.
 */
export function useBack(onBack: () => void): void {
  const run = useRef(onBack);
  useEffect(() => { run.current = onBack; });
  useEffect(() => {
    const Watcher = (window as unknown as { CloseWatcher?: new () => CloseWatcherLike }).CloseWatcher;
    if (!Watcher) return;
    let now: CloseWatcherLike;
    const watch = () => {
      now = new Watcher();
      now.onclose = () => { watch(); run.current(); };
    };
    watch();
    return () => { now.onclose = null; now.destroy(); };
  }, []);
}

/**
 * TODO 146 (AUDIT 2.4.194, 2.4.196): for the overlay of a dialog that holds input. A tap outside, or Back, closes
 * it while nothing in it has changed; once anything has, neither does anything. Changed is anything typed, picked
 * or pasted, or a button pressed in it, even if changed back (O1 (a)): the date boxes and the card picker keep
 * drafts of their own, so the sheet's values can't tell. The X, Cancel, Save and Escape close it themselves.
 */
export function useDismiss(ref: RefObject<HTMLElement | null>, onClose: () => void) {
  const changed = useRef(false);
  const change = () => { changed.current = true; };
  // Not from under another dialog: what is on top has the say.
  useBack(() => { if (!changed.current && isTopDialog(ref.current)) onClose(); });
  return {
    onChange: change,
    onPaste: change, // a whole date pasted into a date box sets it with no change event
    onClickCapture: (e: MouseEvent) => { if ((e.target as Element).closest("button")) change(); },
    onClick: (e: MouseEvent) => { if (e.target === e.currentTarget && !changed.current) onClose(); },
  };
}
