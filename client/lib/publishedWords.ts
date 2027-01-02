// The lines the owner changed for everyone (docs/plans/arabic.md, part 3b): laid over ESSA's own French or Arabic. ESSA opens
// with the ones it last received, asks for newer ones in the background, and shows them the next time it opens, so a slow
// server never holds up a screen and a device with no connection has what it had. In English nothing is asked.
import { apiUrl } from "./appTarget";
import { linesOf, type Line, type Spoken } from "./ownWords";

const key = (language: Spoken) => `essa_published_words_${language}`;
/** Asked for again once the last answer is this old. */
const ASK_AFTER_MS = 60 * 60 * 1000;
const WAIT_MOST_MS = 20_000;

interface Kept { at: number; lines: Record<string, Line> }
function kept(language: Spoken): Kept {
  try {
    const k = JSON.parse(localStorage.getItem(key(language)) ?? "{}") as Partial<Kept> | null;
    return { at: typeof k?.at === "number" ? k.at : 0, lines: linesOf(k?.lines) };
  } catch { return { at: 0, lines: {} }; }
}
const keep = (language: Spoken, k: Kept) => { try { localStorage.setItem(key(language), JSON.stringify(k)); } catch { /* the next opening asks again */ } };

export const readPublished = (language: Spoken): Record<string, Line> => kept(language).lines;

/** Asks for the changed lines and keeps them for the next opening. The request says which language, and nothing about the person. */
export async function askForPublished(language: Spoken, { now = Date.now(), atOnce = false }: { now?: number; atOnce?: boolean } = {}): Promise<boolean> {
  const { at } = kept(language);
  if (!atOnce && at <= now && now - at < ASK_AFTER_MS) return true;
  try {
    const res = await fetch(apiUrl(`/api/words/${language}`), { signal: AbortSignal.timeout(WAIT_MOST_MS), credentials: "omit" });
    if (!res.ok) return false;
    const body = await res.json() as { lines?: unknown } | null;
    if (typeof body?.lines !== "object" || body.lines === null) return false;
    keep(language, { at: now, lines: linesOf(body.lines) });
    return true;
  } catch { return false; }
}
