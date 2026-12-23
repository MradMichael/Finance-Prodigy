// Quick cash logging (owner, 23 Dec 2026: "All three", feature 1 of the ESSA deep dive; plan
// docs/plans/quick-cash.md). One way to ask for the cash entry, from Home's "Log cash" button, the home-screen
// shortcut (/?log=cash) and the evening nudge on the phone: the page opens My Finances' entry form with Cash picked
// and the amount ready to type.

/** The window event the page listens for. */
export const LOG_CASH_EVENT = "essa:log-cash";
/** The query the home-screen shortcut opens: /?log=cash. */
export const LOG_CASH_QUERY = "log";
export const LOG_CASH_VALUE = "cash";

/** Asks the page to open the cash entry. */
export function askLogCash(): void {
  try { window.dispatchEvent(new Event(LOG_CASH_EVENT)); } catch { /* no window: nothing to open */ }
}

/**
 * True when the page was opened by the shortcut (?log=cash). The query is taken off the address, so a reload or a
 * shared link doesn't open the form again.
 */
export function takeLogCashFromAddress(): boolean {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get(LOG_CASH_QUERY) !== LOG_CASH_VALUE) return false;
    url.searchParams.delete(LOG_CASH_QUERY);
    window.history.replaceState(window.history.state, "", url.pathname + (url.search === "?" ? "" : url.search) + url.hash);
    return true;
  } catch {
    return false;
  }
}
