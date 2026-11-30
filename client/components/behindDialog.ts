/**
 * TODO 144 (AUDIT 2.4.191, owner-approved 2026-11-30): what is behind the topmost dialog is blocked with
 * `inert`, so a tap, a key or a screen reader can't reach it. Used by useDialogFocus only.
 *
 * Blocked means silent too, and the announcements behind (sync, save error, offline) must still be heard. So
 * while a dialog is open, two lines at the page root say what a blocked region says, politely or urgently as
 * the region would.
 *
 * Measured in Edge (the accessibility events a screen reader is told of): when the block is lifted, the
 * browser announces every role="alert" that was behind it again, changed or not; a status never. So an alert
 * that was blocked comes back as an assertive status: as urgent when it changes, silent for coming back. (Its
 * role can't be given back later: that announces it as well.) An alert that appears afterwards is a new
 * element, with its own role.
 */

// The regions that announce. `aria-live` decides over the role.
const REGION = '[role="status"], [role="alert"], [role="log"], [aria-live]';
// Not said with a region's words: its buttons and links (they can't be reached), what is hidden from screen
// readers, and a region inside it, which speaks for itself.
const UNSAID = `button, a, [aria-hidden="true"], [hidden], ${REGION}`;
const INLINE = /^(SPAN|STRONG|EM|B|I|SMALL|ABBR)$/;
const NEVER_BLOCKED = "script, style, link, template, next-route-announcer, [data-dialog-says]";
const URGENCIES = ["polite", "assertive"] as const;
type Urgency = (typeof URGENCIES)[number];

// How long the lines stay after the last dialog closes, when they said something: a line that is removed at
// once may not be heard.
const LINES_STAY_MS = 1000;

let top: HTMLElement | null = null;
let blocked: Element[] = [];
let watch: MutationObserver | null = null;
let lines: Record<Urgency, HTMLElement> | null = null;
let goodbye: ReturnType<typeof setTimeout> | undefined;
const known = new WeakMap<Element, string>(); // each region's words, as last seen

function urgency(region: Element): Urgency | null {
  const live = region.getAttribute("aria-live");
  if (live) return live === "polite" || live === "assertive" ? live : null;
  return region.getAttribute("role") === "alert" ? "assertive" : region.hasAttribute("role") ? "polite" : null;
}

function words(el: Element): string {
  let text = "";
  for (const n of Array.from(el.childNodes)) {
    if (n.nodeType === Node.TEXT_NODE) text += n.nodeValue;
    else if (n instanceof Element && !n.matches(UNSAID)) text += INLINE.test(n.tagName) ? words(n) : ` ${words(n)} `;
  }
  return text.replace(/\s+/g, " ");
}

/** Blocks what isn't yet: at each level from the dialog up to the body, its ancestors' other children. */
function cover(): void {
  for (let el: HTMLElement | null = top; el && el !== document.body; el = el.parentElement) {
    for (const other of Array.from(el.parentElement?.children ?? [])) {
      if (other === el || other.hasAttribute("inert") || other.matches(NEVER_BLOCKED)) continue;
      other.setAttribute("inert", "");
      blocked.push(other);
    }
  }
}

/** Lifts what this blocked, and nothing else. */
function lift(): void {
  for (const el of blocked) {
    for (const alert of [el, ...Array.from(el.querySelectorAll('[role="alert"]'))]) {
      if (alert.getAttribute("role") !== "alert" || !alert.textContent?.trim()) continue;
      if (!alert.hasAttribute("aria-live")) alert.setAttribute("aria-live", "assertive");
      alert.setAttribute("role", "status");
    }
    el.removeAttribute("inert");
  }
  blocked = [];
}

/** Says what changed in the regions this blocked. One inside the open dialog isn't blocked: it speaks for itself. */
function repeat(records: MutationRecord[]): void {
  const changed = new Set<Element>();
  for (const r of records) {
    const at = r.target instanceof Element ? r.target : r.target.parentElement;
    const region = at?.closest(REGION);
    if (region) changed.add(region);
    for (const n of Array.from(r.addedNodes)) {
      if (!(n instanceof Element)) continue;
      if (n.matches(REGION)) changed.add(n);
      n.querySelectorAll(REGION).forEach((x) => changed.add(x));
    }
  }
  const say: Record<Urgency, string[]> = { polite: [], assertive: [] };
  for (const region of changed) {
    if (!region.isConnected || !blocked.some((b) => b.contains(region))) continue;
    const text = words(region).trim();
    if ((known.get(region) ?? "") === text) continue;
    known.set(region, text);
    const how = urgency(region);
    if (text && how) say[how].push(text);
  }
  for (const how of URGENCIES) {
    if (!lines || say[how].length === 0) continue;
    // New elements, so that the same words are said again.
    lines[how].replaceChildren(...say[how].map((text) => Object.assign(document.createElement("p"), { textContent: text })));
  }
}

/** The two lines, there before anything is said: one made with its words in it isn't announced. */
function openLines(): void {
  clearTimeout(goodbye);
  if (lines?.polite.isConnected && lines.assertive.isConnected) return;
  removeLines();
  const make = (how: Urgency) => {
    const line = document.createElement("div");
    line.className = "sr-only";
    line.setAttribute("data-dialog-says", "");
    line.setAttribute("aria-live", how);
    line.setAttribute("aria-atomic", "true");
    document.body.appendChild(line);
    return line;
  };
  lines = { polite: make("polite"), assertive: make("assertive") };
}

function removeLines(): void {
  if (lines) for (const how of URGENCIES) lines[how].remove();
  lines = null;
}

function closeLines(): void {
  if (!lines) return;
  if (URGENCIES.some((how) => lines?.[how].hasChildNodes())) goodbye = setTimeout(removeLines, LINES_STAY_MS);
  else removeLines();
}

/**
 * The topmost dialog, or none. What landed behind the last one up to now is said first: a message landing as
 * a dialog closes is said once, here, and not again by the browser.
 */
export function setTopDialog(next: HTMLElement | null): void {
  if (watch) repeat(watch.takeRecords());
  watch?.disconnect();
  watch = null;
  lift();
  top = next;
  if (!top) { closeLines(); return; }
  cover();
  openLines();
  document.querySelectorAll(REGION).forEach((region) => known.set(region, words(region).trim()));
  watch = new MutationObserver((records) => { cover(); repeat(records); });
  watch.observe(document.body, { subtree: true, childList: true, characterData: true });
}

// Dialogs and the notices are all z-50, so the later one on the page is drawn on top, whichever is open. A tap
// on something blocked goes through it, so nothing blocked may be drawn over a dialog.
const OVER_THE_PAGE = 60;
let raised = 0;

/** Draws a dialog's overlay over the page and over the dialogs opened before it. */
export function raise(dialog: HTMLElement, alone: boolean): void {
  raised = alone ? 0 : raised + 1;
  const overlay = dialog.closest<HTMLElement>(".fixed");
  if (overlay) overlay.style.zIndex = String(OVER_THE_PAGE + raised);
}
