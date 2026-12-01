"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { signOut as endSession } from "../lib/auth";
import type { LocalFinancials } from "../lib/localData";
import { isBehind, backUpForSignOut, type BackUpOutcome } from "../lib/signOutBackup";
import { isSyncRefused } from "../lib/syncRefused";
import SignOutDialog from "./SignOutDialog";

/** One try's limit, its conflict's merge included: the upload's own. */
const TRY_MS = 15_000;

export interface SignOutOptions {
  session: { userId: string; email: string } | null;
  /** The account's copy as this page holds it; null (or a throw) when there's none to back up. */
  copy: () => LocalFinancials | null | Promise<LocalFinancials | null>;
  /** Whether this page knows of an upload it still owes (the fingerprints don't cover everything: cards, say). */
  owes?: () => boolean;
  /** Whether this page has stopped backing up. */
  stopped?: () => boolean;
  /** Sign out was pressed: what could change the account here waits. */
  hold?: () => void;
  /** The person stayed: it goes on. `landed`: whether an upload of this sign-out's has got through, by when it's asked. */
  release?: (landed: () => boolean) => void;
}

/**
 * TODO 142 (AUDIT 2.4.190; plan B, owner-approved): the one way a person signs out, behind Home's button and
 * Profile's. Not behind its last backup, or backup off, undecided or stopped: out at once. Behind: the dialog, the
 * upload, then out. A first try that times out is retried once by itself; a second timeout, or a try that fails
 * outright, says so and asks. "Sign out now" is there throughout; "Stay signed in", Escape, a tap outside and Back
 * stay. The forced sign-outs (a session without its key) don't come here: they couldn't upload.
 */
export function useSignOut(options: SignOutOptions): { signOut: () => void; dialog: ReactNode } {
  const router = useRouter();
  const [phase, setPhase] = useState<null | "backing" | "failed">(null);
  const latest = useRef(options);
  useEffect(() => { latest.current = options; });
  // The sign-out under way. Leaving, staying, failing and the page's end each begin another, so that what an earlier
  // try answers afterwards counts for nothing here.
  const run = useRef(0);
  const asked = useRef(false);
  const left = useRef(false);
  const owed = useRef(false);
  const landed = useRef(false);
  const clock = useRef<ReturnType<typeof setTimeout>>(undefined);
  const next = () => { clearTimeout(clock.current); return ++run.current; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => { next(); }, []);

  function leave() {
    if (left.current) return;
    left.current = true;
    next();
    endSession();
    router.push("/sign-in");
  }

  function stay() {
    next();
    asked.current = false;
    setPhase(null);
    latest.current.release?.(() => landed.current);
  }

  function ask() {
    if (asked.current) return;
    asked.current = true;
    landed.current = false;
    owed.current = latest.current.owes?.() ?? false; // before the hold, which clears the page's timer
    latest.current.hold?.();
    void go(next(), false);
  }

  function tryAgain() {
    setPhase("backing");
    void go(next(), true);
  }

  async function go(mine: number, again: boolean) {
    const { session, copy, stopped } = latest.current;
    let data: LocalFinancials | null = null;
    try { data = await copy(); } catch { /* it can't be opened, so it can't be backed up */ }
    if (run.current !== mine) return;
    if (!session || !data) { leave(); return; }
    if (again && isSyncRefused(session.userId)) { next(); setPhase("failed"); return; } // not asked twice
    const behind = !stopped?.() && !landed.current && (owed.current || await isBehind(session.userId, data).catch(() => true));
    if (run.current !== mine) return;
    if (!behind) { leave(); return; }
    setPhase("backing");
    for (let tries = 1; ; tries++) {
      const outcome = await oneTry(mine, session, data);
      if (run.current !== mine) return;
      if (outcome === "timeout" && tries === 1) continue;
      next(); // what lands from here on doesn't sign out under the person's finger
      setPhase("failed");
      return;
    }
  }

  function oneTry(mine: number, session: { userId: string; email: string }, data: LocalFinancials): Promise<BackUpOutcome> {
    const upload = backUpForSignOut(session.userId, session.email, data).then((outcome) => {
      if (outcome === "done") {
        landed.current = true;
        if (run.current === mine) leave(); // the first try too, when it lands during the second
      }
      return outcome;
    });
    const late = new Promise<BackUpOutcome>((resolve) => { clock.current = setTimeout(() => resolve("timeout"), TRY_MS); });
    const mineClock = clock.current;
    return Promise.race([upload, late]).finally(() => clearTimeout(mineClock));
  }

  return {
    signOut: ask,
    dialog: phase && <SignOutDialog failed={phase === "failed"} onSignOutNow={leave} onTryAgain={tryAgain} onStay={stay} />,
  };
}
