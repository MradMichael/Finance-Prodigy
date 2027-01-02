// Sending the owner's changed lines to everyone (docs/plans/arabic.md, part 3b). The server decides who the owner is, by the
// signed-in account's password proof; this only carries it.
import { apiUrl } from "./appTarget";
import { getSession } from "./auth";
import { getSyncToken, strongTokenFor } from "./crypto";
import type { Line, Spoken } from "./ownWords";

export interface Change { language: Spoken; english: string; /** null: back to ESSA's own line. */ line: Line | null }
const WAIT_MOST_MS = 30_000;
const UNREACHABLE = "The server couldn't be reached, so nothing was published. Try again in a minute.";

async function send(path: string, more: object): Promise<Response | null> {
  const session = getSession(), token = getSyncToken();
  if (!session || !token) return null;
  return fetch(apiUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: session.email, token, strongToken: await strongTokenFor(session.email, token), ...more }),
    signal: AbortSignal.timeout(WAIT_MOST_MS),
  });
}

/** Whether the account signed in here may publish. */
export async function mayPublish(): Promise<boolean> {
  try { return (await send("/api/words/owner", {}))?.ok === true; } catch { return false; }
}

/** What went wrong, in words, or null once everyone has them. */
export async function publishWords(changes: Change[]): Promise<string | null> {
  try {
    const res = await send("/api/words/publish", { changes });
    if (res === null) return "Sign in again, then publish.";
    if (res.ok) return null;
    if (res.status === 403) return "The server didn't accept this account. Sign out and in again, then publish.";
    if (res.status === 422) return "The server found a line with a figure missing, so nothing was published.";
    if (res.status === 429) return "Too many tries. Wait a few minutes, then publish.";
    return UNREACHABLE;
  } catch { return UNREACHABLE; }
}
