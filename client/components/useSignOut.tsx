"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { signOut as endSession } from "../lib/auth";
import { forgetDeviceUnlock } from "../lib/deviceUnlock";
import { clearPhoneReminders } from "../lib/phoneReminders";
import { afterAppStorage } from "../lib/appStorage";
import type { LocalFinancials } from "../lib/localData";
import { isBehind, backUpForSignOut, type BackUpOutcome } from "../lib/signOutBackup";
import { isSyncRefused } from "../lib/syncRefused";
import SignOutDialog, { type SignOutPhase } from "./SignOutDialog";

/** One try's limit, its conflict's merge included: the upload's own. */
const TRY_MS = 15_000;

export interface SignOutOptions {
  session: { userId: string; email: string } | null;
  /** The account's copy as this page holds it; null (or a throw) when there's none to back up. */
  copy: () => LocalFinancials | null | Promise<LocalFinancials | null>;
  /** Whether this page knows of an upload it still owes (the fingerprints don't cover everything: cards, say). */
  owes?: () => boolean;
  /** Whether this page has stopped backing up (a copy from newer code, backup off): out at once. */
  stopped?: () => boolean;
  /** TODO 149 (F2): whether this page knows the server refused this device's password (its own stop, which storage may not have kept). */
  refused?: () => boolean;
  /** Sign out was pressed: what could change the account here waits. */
  hold?: () => void;
  /** The person stayed: it goes on. `landed`: whether this sign-out's upload has got through (or was declined), by when it's asked. */
  release?: (landed: () => boolean) => void;
  /** TODO 149 (D): this sign-out's upload got through, or the person kept their backup when asked: nothing of `copy` is left to upload. */
  backedUp?: (copy: LocalFinancials) => void;
  /** TODO 149: this sign-out's upload found the server refusing this device's password. */
  onRefused?: () => void;
}

/**
 * TODO 142 (AUDIT 2.4.190; plan B, owner-approved): the one way a person signs out, behind Home's button and
 * Profile's. Not behind its last backup, or backup off, undecided or stopped: out at once. Behind: the dialog, the
 * upload, then out. A first try that times out is retried once by itself; a second timeout, or a try that fails
 * outright, says so and asks. "Sign out now" is there throughout; "Stay signed in", Escape, a tap outside and Back
 * stay. The forced sign-outs (a session without its key) don't come here: they couldn't upload.
 *
 * TODO 149 (AUDIT 2.4.199, 2.4.200; owner-decided 2026-12-01): an upload of this sign-out that lands while it's backing
 * up signs out, whichever try it was (B); once it has said it couldn't, it says B-S7 instead, with "Sign out" and "Stay
 * signed in" (F1); after the person stayed, the page is told (D). An older sign-out's answers count for nothing (A). A
 * kept backup leaves nothing to upload, but isn't backed up (C). A refused password is said (B-S8), with no request and
 * no "Try again": found before, once the comparison says something isn't backed up; found by this sign-out, at once
 * (F2, F3).
 */
export function useSignOut(options: SignOutOptions): { signOut: () => void; dialog: ReactNode } {
  const router = useRouter();
  const [phase, setPhase] = useState<SignOutPhase | null>(null);
  // What the dialog says, for answers that come between renders.
  const shown = useRef<SignOutPhase | null>(null);
  const latest = useRef(options);
  useEffect(() => { latest.current = options; });
  // The try under way. Leaving, staying, failing and the page's end each begin another, so that the continuation of
  // an earlier try counts for nothing here.
  const run = useRef(0);
  // TODO 149 (A): the sign-out under way. Each press of Sign out begins one, and the page's end too, so that what an
  // older sign-out's upload answers counts for nothing.
  const sid = useRef(0);
  const asked = useRef(false);
  const left = useRef(false);
  const owed = useRef(false);
  // The sign-out whose upload landed or was declined: nothing of its copy is left to upload.
  const settled = useRef(0);
  // The server refused this device's password, as this page saw it (storage may not keep the mark).
  const refusedSeen = useRef(false);
  const clock = useRef<ReturnType<typeof setTimeout>>(undefined);
  const next = () => { clearTimeout(clock.current); return ++run.current; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => { next(); sid.current++; }, []);

  function show(p: SignOutPhase | null) {
    shown.current = p;
    setPhase(p);
  }

  function leave() {
    if (left.current) return;
    left.current = true;
    next();
    endSession();
    forgetDeviceUnlock(); // app plan item 3: Sign out means the password next time
    void clearPhoneReminders(); // app plan item 4: no bill names on a signed-out phone
    // Review of 12 Dec: in the app, only once its own storage has lost the session and the fingerprint mark too, so
    // closing the app straight after can't bring them back on the next start. At once on the website.
    afterAppStorage(() => router.push("/sign-in"));
  }

  function stay() {
    next();
    asked.current = false;
    show(null);
    const mine = sid.current;
    latest.current.release?.(() => settled.current === mine);
  }

  function ask() {
    if (asked.current) return;
    asked.current = true;
    sid.current++;
    owed.current = latest.current.owes?.() ?? false; // before the hold, which clears the page's timer
    latest.current.hold?.();
    void go(next(), sid.current);
  }

  function tryAgain() {
    show("backing");
    void go(next(), sid.current);
  }

  async function go(mine: number, sign: number) {
    const { session, copy, stopped, refused } = latest.current;
    let data: LocalFinancials | null = null;
    try { data = await copy(); } catch { /* it can't be opened, so it can't be backed up */ }
    if (run.current !== mine) return;
    if (!session || !data) { leave(); return; }
    const behind = !stopped?.() && settled.current !== sign && (owed.current || await isBehind(session.userId, data).catch(() => true));
    if (run.current !== mine) return;
    if (!behind) { leave(); return; }
    // F2: refused, so no request (each would count toward the account's lock): said, with the way to fix it.
    if (refusedSeen.current || isSyncRefused(session.userId) || refused?.()) { next(); show("refused"); return; }
    show("backing");
    for (let tries = 1; ; tries++) {
      const outcome = await oneTry(sign, session, data);
      if (run.current !== mine) return;
      if (outcome === "timeout" && tries === 1) continue;
      next(); // what lands from here on doesn't sign out under the person's finger
      show("failed");
      return;
    }
  }

  /** Every answer of every try, whenever it comes: the dialog's, or the page's once the person stayed. */
  function answered(sign: number, outcome: BackUpOutcome, data: LocalFinancials) {
    if (sign !== sid.current || left.current) return; // A: an older sign-out's, or gone
    if (outcome === "done" || outcome === "declined") {
      settled.current = sign;
      latest.current.backedUp?.(data);
      if (shown.current === "backing") leave(); // B: whichever try it was
      else if (shown.current === "failed" && outcome === "done") { next(); show("backedUp"); } // F1; declined: B-S3 stays (C)
    } else if (outcome === "refused") {
      refusedSeen.current = true;
      latest.current.onRefused?.();
      if (shown.current === "backing" || shown.current === "failed") { next(); show("refused"); } // F3
    }
  }

  function oneTry(sign: number, session: { userId: string; email: string }, data: LocalFinancials): Promise<BackUpOutcome> {
    const upload = backUpForSignOut(session.userId, session.email, data).then((outcome) => {
      answered(sign, outcome, data);
      return outcome;
    });
    const late = new Promise<BackUpOutcome>((resolve) => { clock.current = setTimeout(() => resolve("timeout"), TRY_MS); });
    const mineClock = clock.current;
    return Promise.race([upload, late]).finally(() => clearTimeout(mineClock));
  }

  return {
    signOut: ask,
    dialog: phase && <SignOutDialog phase={phase} onSignOutNow={leave} onTryAgain={tryAgain} onStay={stay} />,
  };
}
