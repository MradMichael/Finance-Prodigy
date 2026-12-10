// TODO 137 (owner, 2026-12-09, A): the one listener for the page going away.
//
// A page that's closed, reloaded or navigated away from first becomes hidden, then gets `pagehide` (the HTML standard);
// a page moved to the background (another app, the screen locked, another tab) becomes hidden. On a phone that's often
// the last thing it hears before the system ends it. So what's owed is sent then, from inside the event: a closing page
// never runs what comes after a wait.
//
// Home registers what to do (`whenLeaving`). It stays registered when Home closes, so an edit's upload still waiting its
// 2.5 s goes when the tab does; the next Home replaces it. It runs once per time the page goes away (hidden, then
// `pagehide`, is one); coming back into view allows the next.
import { isEmptyFinancials, DELETED_COLLECTIONS, type LocalFinancials } from "./localData";

let leave: (() => void) | null = null;
let listening = false;
let gone = false;

function onLeave(e: Event): void {
  if (e.type === "visibilitychange") {
    if (document.visibilityState !== "hidden") { gone = false; return; }
  }
  if (gone) return;
  gone = true;
  leave?.();
}

/** What to do when the page goes away; null for nothing. */
export function whenLeaving(fn: (() => void) | null): void {
  leave = fn;
  if (listening || typeof window === "undefined") return;
  document.addEventListener("visibilitychange", onLeave);
  window.addEventListener("pagehide", onLeave);
  listening = true;
}

/**
 * Whether a copy may be sent as the page goes away. An empty copy holding no deletions isn't: before it replaces a
 * backup, its check asks the server (COPY-11), and a closing page can't wait for that. It goes the ordinary way.
 */
export function canSendWhenLeaving(data: LocalFinancials): boolean {
  if (!isEmptyFinancials(data)) return true;
  return DELETED_COLLECTIONS.some((c) => (data.deletedKeys?.[c] ?? []).length > 0);
}
