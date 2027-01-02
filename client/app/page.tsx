"use client";

import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from "react";
import { useScrollFocus } from "../components/useScrollFocus";
import { MERGE_NOT_STORED, PUSH_NOT_RECORDED_NOTICE } from "../lib/storageNotices";
import { syncStatusLongLabel } from "../components/shell/SyncDot";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { loadFailure, type LoadFailure } from "../lib/loadFailure";
import FinancialDashboard from "../components/FinancialDashboard";
import DueReminder from "../components/DueReminder";
import { usePhoneReminders } from "../components/usePhoneReminders";
// R3 (owner, session 33): every screen but the Overview loads on first use (screens.lazy.tsx).
import {
  InputPanel, TransactionsScreen, CategoriesScreen, GoalsScreen, DebtsScreen, BudgetScreen, SetupScreen, RecurringScreen,
  ProjectionsScreen, JourneyScreen, CurrencyScreen, TripsScreen, BalanceCheckScreen, WishlistScreen, StatisticsScreen, MonthlyReportScreen, DailySpendScreen, AffordScreen, YearlyCostsScreen, LentScreen, YearPlanScreen, preloadScreens,
} from "./screens.lazy";
import Sidebar from "../components/shell/Sidebar";
import BottomNav from "../components/shell/BottomNav";
import TopBar from "../components/shell/TopBar";
import { NAV, type Screen, type SyncStatus } from "../components/screens/shared";
import { paydayOf, loadData, saveData, isEmptyFinancials, buildRecurringConfirmLog, billPayment, fmtDate, recurringAmountDue, nextConfirmTarget, isCycleConfirmed, autoPurgeExpired, syncAllowed, saveFailureKind, SAVE_FAILURE_REASON, lbpRateOf, watchStoredCopy, confirmCurrencyRate } from "../lib/localData";
import { unexpiredDeleted } from "../lib/recentlyDeleted";
import type { LocalFinancials, StoredRecurring } from "../lib/localData";
import { computeDashboard } from "../lib/computeDashboard";
import { closeLabelLong, currentCycleKey, calendarKeyForDate, type CycleKey, type CycleHistory } from "../lib/period";
import { getSession, hasValidSession, signOut } from "../lib/auth";
import { useSignOut } from "../components/useSignOut";
import { isBehind } from "../lib/signOutBackup";
import { useBackupState } from "../components/useBackupState";
import type { Session } from "../lib/auth";
import { whenLeaving } from "../lib/leavingUpload";
import { syncStopText } from "../lib/appUpdate";
import { isAppBuild } from "../lib/appTarget";
import AppUpdateScreen from "../components/AppUpdateScreen";
import TestAppNotice from "../components/TestAppNotice";
import WhatsNew from "../components/WhatsNew";
import { pushToServer, pullFromServer, hasAutoPulled, markAutoPulled, mergeAndPush, recordMergeStored, recordRestoreStored, fetchAndMerge, buildMergeNoticeText, checkEmailExists, applyBackupChoice, getLastSyncTime, NEWER_BACKUP_MESSAGE, OUTDATED_BUILD_MESSAGE, type BackupChoice } from "../lib/syncService";
import { sealAheadForServer } from "../lib/sealedAhead";
import { saveSeen, loadSeen } from "../lib/syncSeen";
import { takeUnseenClashes } from "../lib/clashNotice";
import { closedCyclesChanged, CLOSED_TOTALS_SENTENCE } from "../lib/closedCycleNotice";
import { useTheme } from "../contexts/ThemeContext";
import { Signet } from "../components/EssaBrand";
import RecurringModelNoticeModal from "../components/RecurringModelNoticeModal";
import SyncChoicePrompt from "../components/SyncChoicePrompt";
import ConfirmEmailDialog from "../components/ConfirmEmailDialog";
import { emailTicketFor } from "../lib/emailCode";
import { EMAIL_CODE } from "../lib/emailCodeMessages";
import { useEncryptsBackup } from "../components/useEncryptsBackup";
import { BACKUP_DAMAGED_STOP, isBackupDamaged } from "../lib/damagedBackup";
import { signOutRefusedDevice } from "../lib/signedOutElsewhere";
import { afterAppStorage } from "../lib/appStorage";
import { SYNC_REFUSED_MESSAGE, SEALED_ELSEWHERE_MESSAGE, isSyncRefused, markSyncRefused, isBackupSealedElsewhere } from "../lib/syncRefused";
import EditDebtSheet from "../components/EditDebtSheet";
import EditRecurringSheet from "../components/EditRecurringSheet";
import EditGoalSheet from "../components/EditGoalSheet";
import EditAssetSheet from "../components/EditAssetSheet";
import PayDebtSheet from "../components/PayDebtSheet";
import EditTransactionSheet from "../components/EditTransactionSheet";
import { todayCalendarDay } from "../lib/calendarDay";
import OfflineNotice, { backupRetriesOnReconnect } from "../components/OfflineNotice";
import PaidWithDialog from "../components/PaidWithDialog";
import { mustAskPaidWith, rememberPaidWith, type PaidWith } from "../lib/paidWith";
import { fmtCur } from "../components/screens/shared";
import { linkLoggedEntry, loggedEntries, unlinkLoggedEntry } from "../lib/alreadyLogged";
import { LOG_CASH_EVENT, takeLogCashFromAddress } from "../lib/cashEntry";
import { said, t } from "../lib/words";

// ─────────────────────────────────────────────────────────────────────────────
// HOME
// ─────────────────────────────────────────────────────────────────────────────
const SYNC_DEBOUNCE_MS = 2500; // wait 2.5 s after last change before pushing
// SYNC-1 step 3: opening ESSA, or coming back to it, fetches at most this often.
const FETCH_MIN_INTERVAL_MS = 60_000;
// ERR-02: after a failed upload, retry this many minutes after the failure.
const BACKUP_RETRY_MINUTES = [1, 5, 15] as const;

/**
 * A failed upload or fetch (owner, 2026-10-07): "Offline" only when the device
 * is actually offline, which the browser reports as navigator.onLine false.
 * True can't prove the server was reachable, so a server error, a wait that
 * ran out, or a network error while the browser believes it's online all
 * read "Couldn't reach backup".
 */
function failedSyncStatus(): SyncStatus {
  return typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "unreachable";
}

export default function Home() {
  const router  = useRouter();
  const T       = useTheme();
  // A11Y-05: the main scrolling areas are Tab stops when nothing in them is (Statistics).
  const loadingScrollRef = useScrollFocus();
  const mainScrollFocus = useScrollFocus();
  const mainScrollEl = useRef<HTMLDivElement | null>(null);
  const mainScrollRef = useCallback((el: HTMLDivElement | null) => { mainScrollEl.current = el; mainScrollFocus(el); }, [mainScrollFocus]);
  const [session,    setSession]    = useState<Session | null>(null);
  const [financials, setFinancials] = useState<LocalFinancials | null>(null);
  const [screen,     setScreen]     = useState<Screen>("overview");
  // Quick cash logging (docs/plans/quick-cash.md): each ask opens My Finances' entry form with Cash picked.
  const [cashEntrySignal, setCashEntrySignal] = useState(0);
  /** Goals asked for a place to add one: My Finances opens there, once. */
  const [goalsAsked, setGoalsAsked] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("idle");
  // Phase 2.7 sub-phase 3 -- what an automatic merge actually did, worded
  // for the user (buildMergeNoticeText). Deliberately NOT cleared by any
  // timer, unlike syncStatus above: a silent-by-default notification about
  // money changing is exactly what the owner asked this to avoid (2026-09-01)
  // -- it stays until manually dismissed, whatever the conflict count.
  const [mergeNotice, setMergeNotice] = useState<{ text: string; showReviewLink: boolean } | null>(null);
  // A change by hand moved a closed cycle's totals (docs/plans/hand-changes-closed-cycle.md). Stays until dismissed too.
  const [closedNotice, setClosedNotice] = useState<string | null>(null);
  // Mirrors loggingRecurringRef for rendering (disables the Confirm button
  // while its own write is in flight) -- the ref below is the actual
  // guard; this is display-only and can lag it by a render.
  const [loggingRecurringIds, setLoggingRecurringIds] = useState<Set<string>>(new Set());
  // Brief post-success state (2.4.30, finding 3) -- without this, the
  // button reverts straight to "Confirm" (now correctly targeting the
  // NEXT cycle, not a duplicate of the one just confirmed), which reads as
  // "nothing happened" and invites another click. Cleared on a timer, not
  // on next render, so it's visible even if nothing else changes on screen.
  const [justConfirmedIds, setJustConfirmedIds] = useState<Set<string>>(new Set());
  const justConfirmedTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const syncTimer   = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Audit 2.4.153, opt-in sync part 3. null = not yet known; the prompt waits
  // for it rather than guessing, so it never shows the wrong variant.
  const [serverHasCopy, setServerHasCopy] = useState<boolean | null>(null);
  const [choosingBackup, setChoosingBackup] = useState(false);
  const sessionRef  = useRef<Session | null>(null);
  // Synchronous re-entrancy guard for handleLogRecurringPayment -- a second
  // click for the same item, arriving before the first click's handleChange
  // has resolved, reads this before doing anything else and bails. Must be
  // a ref, not state: state updates aren't guaranteed to have committed
  // before a rapid second click re-enters the handler, which is exactly
  // the race that let a double-click create two transactions for the same
  // bill.
  const loggingRecurringRef = useRef<Set<string>>(new Set());
  // Same re-entrancy-guard shape as loggingRecurringRef, but keyed by
  // `${recurringId}:${dueISO}` rather than just recurringId (2.4.31 backfill)
  // -- a user can have several pending backfill cycles for the same item
  // open at once, and confirming one must not disable the others.
  const backfillingRef = useRef<Set<string>>(new Set());
  const [backfillingIds, setBackfillingIds] = useState<Set<string>>(new Set());
  // Shared edit surface (usability backlog, 2026-08-29): one implementation
  // per entity, opened from wherever a user is looking at it (InputPanel's
  // Manage tab, or the entity's own standalone screen), instead of a second,
  // independently-written edit UI per screen -- the exact duplication shape
  // that has already produced five real bugs in this codebase.
  type EditTarget = { kind: "transaction" | "debt" | "recurring" | "goal" | "asset"; id: string };
  const [editing, setEditing] = useState<EditTarget | null>(null);
  const handleEdit = (kind: EditTarget["kind"], id: string) => setEditing({ kind, id });
  // TODO 151, PR 2 (owner, 2026-12-09): an entry deleted or purged (on another device, or here) while its sheet is open is
  // gone, as an asset removed elsewhere is: the sheet closes, so Save can't write what was typed into the deleted or purged
  // copy, nor "Add to Recurring" add a payment from it, and it doesn't open again if the entry is restored.
  // A purged entry keeps its deletion stamp (purgeTransaction), so one check covers both.
  const liveEntry = (id: string) => financials?.transactions.find((t) => t.id === id && t.deletedAt == null);
  const editingGone = editing?.kind === "transaction" && financials !== null && !liveEntry(editing.id);
  useEffect(() => { if (editingGone) setEditing(null); }, [editingGone]);
  // "Record a payment" for a debt -- previously only reachable from
  // InputPanel's Manage tab, now also from DebtsScreen itself.
  const [payingDebtId, setPayingDebtId] = useState<string | null>(null);

  // keep a stable ref so the debounce closure always sees the latest session
  useEffect(() => { sessionRef.current = session; }, [session]);

  // SYNC-1 step 3: the copy the background fetch merges into, read when the
  // pull LANDS, so an edit made while the server was waking is part of the
  // merge. handleChange (and the fetch's merge) set it the moment they hand a
  // copy over, ahead of the render that shows it; every commit sets it to
  // what it shows.
  // AUDIT 2.4.170 (session 64): at commit, not in a passive effect. An edit
  // that lands after a commit and before that render's effects run would
  // otherwise be put back to the older copy by this very effect, and the
  // monthly snapshot (below) couldn't tell that a newer copy exists.
  const financialsRef = useRef<LocalFinancials | null>(null);
  useLayoutEffect(() => { financialsRef.current = financials; }, [financials]);
  const lastFetchAtRef = useRef(0);
  const fetchingRef = useRef(false);

  // ERR-01 (2026-10-01): a failed save used to be silent. The screen
  // updates before the save, so a refused write left an edit that looked kept
  // and was gone on reload. Now every save in this file goes through persist:
  // on failure the screen goes back to the last state actually stored, and
  // the reason stays on screen until dismissed (like mergeNotice below).
  //
  // lastSaved is that last stored state. saveSeq tells the latest save from a
  // superseded one: a newer change is built on top of an older one, so if the
  // older save fails while the newer is still in flight, the newer one's own
  // save reports for both. autoWritesPaused stops the load-time snapshot and
  // purge writes from retrying a refused write on every render; the user's
  // next change is the retry, and a success lifts the pause.
  const lastSavedRef = useRef<LocalFinancials | null>(null);
  const saveSeqRef = useRef(0);
  const lastSavedSeqRef = useRef(0);
  const autoWritesPausedRef = useRef(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // ERR-04 (session 22; approved and merged in session 23, b173718): the account's data couldn't be loaded (a record
  // that won't decrypt throws DECRYPT_FAILED, on purpose). Nothing caught it, and the
  // page sat on its loading screen.
  const [loadFailed, setLoadFailed] = useState<LoadFailure | null>(null);

  const persist = useCallback(async (next: LocalFinancials, userId: string): Promise<boolean> => {
    const seq = ++saveSeqRef.current;
    try {
      await saveData(next, userId);
    } catch (err) {
      if (seq !== saveSeqRef.current) return false;
      autoWritesPausedRef.current = true;
      setSaveError(SAVE_FAILURE_REASON[saveFailureKind(err)]);
      if (lastSavedRef.current) setFinancials(lastSavedRef.current);
      return false;
    }
    if (seq > lastSavedSeqRef.current) {
      lastSavedSeqRef.current = seq;
      lastSavedRef.current = next;
    }
    // Only the latest save speaks for the screen: an older one landing late
    // mustn't clear a failure the newer one just reported.
    if (seq === saveSeqRef.current) {
      autoWritesPausedRef.current = false;
      setSaveError(null);
    }
    return true;
  }, []);

  // Two tabs (DD-04; docs/plans/two-tabs.md): another tab's save, or a save here that took one in, shows at once, so
  // this tab's next change is made on the stored copy rather than an older one.
  useEffect(() => {
    if (!session) return;
    return watchStoredCopy(session.userId, (copy) => {
      const shown = { ...copy, userName: session.name };
      lastSavedRef.current = shown;
      financialsRef.current = shown;
      setFinancials(shown);
    });
  }, [session]);

  // ERR-02 (owner, 2026-10-07): a failed upload stays shown, with Try again,
  // until the next successful one, and retries 1, 5 and 15 minutes after the
  // failure and when the browser comes back online. A retry that fails
  // doesn't start a new series; the next edit's failure does.
  // R3 (session 33): every screen's code, fetched once the browser is idle after the first paint, so a
  // screen still opens if the connection drops later in the session.
  useEffect(() => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) { const id = w.requestIdleCallback(() => { void preloadScreens(); }, { timeout: 4000 }); return () => w.cancelIdleCallback?.(id); }
    const id = window.setTimeout(() => { void preloadScreens(); }, 2000);
    return () => window.clearTimeout(id);
  }, []);
  const [backupFailed, setBackupFailed] = useState(false);
  // U3 (owner, session 33, DECISIONS_PENDING 17 (a)): the failed-backup notice, dismissed until a backup succeeds.
  const [backupNoticeDismissed, setBackupNoticeDismissed] = useState(false);
  useEffect(() => { if (!backupFailed) setBackupNoticeDismissed(false); }, [backupFailed]);
  // ERR-03 (session 22; approved and merged in session 23, b173718): past the server's 2 MB cap. Retrying can't help,
  // so ERR-02's notice ("ESSA will try again") and retries don't apply.
  const [backupTooLarge, setBackupTooLarge] = useState(false);
  // A change made since the last upload that landed (docs/plans/backup-label-true.md): My Finances doesn't call it backed up.
  const [uploadOwed, setUploadOwed] = useState(false);
  const [syncsRecorded, setSyncsRecorded] = useState(0); // up when a fetch records the server's copy with no upload after it
  const backupFailedRef = useRef(false);
  useEffect(() => { backupFailedRef.current = backupFailed; }, [backupFailed]);
  const retryTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const retryBackupRef = useRef<() => void>(() => {});
  // Travel slice 0 (owner-approved message, session 15): the backup, or this
  // device's copy, was written by newer code. This device stops syncing (no
  // upload, fetch or retry) until it's reloaded, and says so.
  const [newerBackup, setNewerBackup] = useState(false);
  const [outdatedBuild, setOutdatedBuild] = useState(false); // TODO 154: the stop was the server's build floor (S2)
  const newerBackupRef = useRef(false);
  // SEC-07 amended (owner, session 26, item 2; merged in session 28): a push or pull
  // refused for its credentials (a password changed on another device) stops every
  // automatic server request, uploads, retries, fetches and the conflict merge, until
  // a sign-in on this device. Each refused request counts toward the account's lock,
  // so this device fails once and can't lock it. Kept across reloads (lib/syncRefused.ts).
  const [syncRefused, setSyncRefused] = useState(false);
  const syncRefusedRef = useRef(false);
  const refusedHere = () => syncRefusedRef.current || isSyncRefused(sessionRef.current?.userId);
  useEffect(() => { const r = isSyncRefused(session?.userId); syncRefusedRef.current = r; setSyncRefused(r); }, [session]);
  const stopForRefusedCredentials = useCallback(({ stay = false }: { stay?: boolean } = {}) => {
    syncRefusedRef.current = true;
    setSyncRefused(true);
    const id = sessionRef.current?.userId;
    if (id) markSyncRefused(id);
    setBackupFailed(false);
    retryTimersRef.current.forEach(clearTimeout); retryTimersRef.current = [];
    setSyncStatus(failedSyncStatus());
    // docs/plans/other-devices-sign-out.md: the password changed on another device, so this one is signed out, once what
    // it's saving is stored. Not when the person has just chosen to stay (`stay`).
    const s = sessionRef.current;
    if (stay || !s) return;
    void (async () => {
      while (savingRef.current > 0) await new Promise((r) => setTimeout(r, 50));
      if (signingOutRef.current || sessionRef.current?.userId !== s.userId) return;
      if (signOutRefusedDevice(s)) afterAppStorage(() => router.replace("/sign-in"));
    })();
  }, [router]);
  const stopForNewerBackup = useCallback(() => {
    newerBackupRef.current = true;
    setNewerBackup(true);
    setBackupFailed(false);
    retryTimersRef.current.forEach(clearTimeout); retryTimersRef.current = [];
    setSyncStatus("idle");
  }, []);

  // docs/plans/damaged-backup-kept.md: the server's copy can't be read. pushToServer sends nothing while that stands, so
  // this only says so. The fetch still looks, and lifts it once the copy opens or is gone.
  const [backupDamaged, setBackupDamaged] = useState(false);
  useEffect(() => { setBackupDamaged(isBackupDamaged(session?.userId)); }, [session]);
  const stopForDamagedBackup = useCallback(() => {
    setBackupDamaged(true);
    setBackupFailed(false);
    retryTimersRef.current.forEach(clearTimeout); retryTimersRef.current = [];
    setSyncStatus("idle");
  }, []);

  // docs/plans/email-code.md: a new backup waits for the address to be confirmed. Uploads stop, and it's said with a button,
  // until it is; or until a backup is there after all, from another device.
  const [emailNeeded, setEmailNeeded] = useState(false);
  const [confirmingEmail, setConfirmingEmail] = useState(false);
  const emailNeededRef = useRef(false);
  const emailAsked = useCallback((needed: boolean) => { emailNeededRef.current = needed; setEmailNeeded(needed); }, []);
  const stopForEmail = useCallback(() => {
    emailAsked(true);
    setBackupFailed(false);
    retryTimersRef.current.forEach(clearTimeout); retryTimersRef.current = [];
    setSyncStatus("idle");
  }, [emailAsked]);

  // TODO 154 (owner, 2026-12-07): the server's build floor refused this app. The same stop, with its own sentence.
  const stopForOutdatedBuild = useCallback(() => { setOutdatedBuild(true); stopForNewerBackup(); }, [stopForNewerBackup]);

  // ERR-03: past the server's size cap. Its own notice, and no retries (they can't succeed).
  const stopForTooLarge = useCallback(() => {
    setBackupFailed(false); setBackupTooLarge(true);
    retryTimersRef.current.forEach(clearTimeout); retryTimersRef.current = [];
    setSyncStatus(failedSyncStatus());
  }, []);

  const savingRef = useRef(0); // changes being saved: their upload's timer is armed only once they are
  /** An upload landed: nothing is owed, unless a newer change is being saved or waits for its own. */
  const uploadLanded = useCallback(() => { if (syncTimer.current === null && savingRef.current === 0) setUploadOwed(false); }, []);

  // TODO 137 (owner, 2026-12-09): `leaving` is the upload sent as the page goes away (the effect below whenLeaving).
  const autoSync = useCallback(async (data: LocalFinancials, email: string, { isRetry = false, leaving = false }: { isRetry?: boolean; leaving?: boolean } = {}) => {
    // Audit 2.4.153: the gate. Every automatic upload in this file reaches
    // the network through here -- an edit, the monthly-snapshot write on
    // load, the auto-purge write on load, and the conflict merge below -- so
    // one check stops all four. Undecided is paused, not on.
    if (!syncAllowed(data)) return;
    if (newerBackupRef.current) return; // travel slice 0: stopped until reloaded
    if (refusedHere()) return; // SEC-07 amended: stopped until a sign-in here
    if (emailNeededRef.current && !emailTicketFor(email)) return;
    setSyncStatus("syncing");
    const onScreenAtStart = financialsRef.current; // item 8b: what the screen held when this sync began
    let result = await (leaving ? pushToServer(email, data, { leaving: true }) : pushToServer(email, data));
    // TODO 137 (D2's guard): the leaving upload created nothing (no copy on the server) or wasn't sent (an empty copy,
    // whose check asks the server). This page is still here, so the ordinary upload goes now: it creates the backup
    // with the recovery code, or asks first.
    if (result.noCopy || result.notSent) result = await pushToServer(email, data);
    // Travel slice 0: a copy from newer code isn't uploaded; this device stops syncing and says so.
    if (result.newerVersion) { stopForNewerBackup(); return; }
    if (result.outdatedBuild) { stopForOutdatedBuild(); return; } // TODO 154
    if (result.credentialsRefused) { stopForRefusedCredentials(); return; }
    if (result.unreadable) { stopForDamagedBackup(); return; }
    if (result.emailNotConfirmed) { stopForEmail(); return; }
    // 2.4.38: a conflict isn't a transient failure a retry would fix.
    // Phase 2.7 sub-phase 3: attempt an automatic merge instead of only
    // setting the static indicator -- pull the server's current data,
    // merge transactions (both devices' new transactions survive,
    // tombstones win, a genuine same-id conflict resolves by updatedAt),
    // push the merged result. Falls back to the static "conflict"
    // indicator (stays visible until resolved via Merge on the profile
    // page; Push is gone, TODO 153) only if the merge itself can't complete.
    if (result.conflict) {
      const merged = await mergeAndPush(email, data);
      // Travel slice 0: a backup from newer code is neither merged into nor written over; this device stops syncing and says so.
      if (!merged.ok && merged.newerVersion) { stopForNewerBackup(); return; }
      if (!merged.ok && merged.outdatedBuild) { stopForOutdatedBuild(); return; } // TODO 154
      if (!merged.ok && merged.credentialsRefused) { stopForRefusedCredentials(); return; }
      if (!merged.ok && merged.unreadable) { stopForDamagedBackup(); return; }
      // Session 23, item 5 (owner): the merged push refused for size is ERR-03's case, not a conflict.
      if (!merged.ok && merged.tooLarge) { stopForTooLarge(); return; }
      if (!merged.ok) { setSyncStatus("conflict"); return; }
      // Item 8b (owner, session 56): the merge was built from the copy this sync started with, and it took three
      // network waits. If the person changed something meanwhile, storing and showing the merge would put that
      // change out of sight (and lose it if the tab closed before its own sync). The server has the merge
      // (mergeAndPush pushed it), so it stays there, and the newer copy reaches it the way every change does: an
      // edit schedules its own upload (handleChange), and a fetch's merge uploads when the server is behind.
      if (financialsRef.current !== onScreenAtStart) return;
      const userId = sessionRef.current?.userId;
      // DI-15: the sync is recorded only once the merged copy is stored here.
      // A failed store records nothing and drops nothing: the previous record
      // still describes this device's copy (owner, session 8; lib/syncService.ts).
      if (!userId) { setSyncStatus("idle"); return; }
      if (await persist(merged.mergedData, userId)) {
        setFinancials(merged.mergedData);
        await recordMergeStored(userId, merged);
      } else {
        // Session 8 (owner-approved wording, merged session 9): the merge is in the backup,
        // not on this device. No "Synced" and no merge notice: it would name
        // changes this device doesn't show. persist has already shown the save
        // error, with its reason; this says what is on this device.
        setMergeNotice({ text: MERGE_NOT_STORED, showReviewLink: false });
        setBackupFailed(false); // the backup did take it
        retryTimersRef.current.forEach(clearTimeout); retryTimersRef.current = [];
        setSyncStatus("idle");
        return;
      }
      // Plan H 5d: the changes both devices made that this device hasn't shown,
      // the ones this merge settled included (they are in the merged copy).
      const named = await takeUnseenClashes(userId, merged.mergedData, undefined, { firstSync: merged.firstSync });
      const notice = buildMergeNoticeText(merged.addedFromServer, merged.conflictDetails, named, merged.replacedCloses, merged.nonTransactionDivergence ?? [], merged.closedEdits ?? [], merged.resetElsewhere);
      if (notice.text) setMergeNotice(notice);
      setBackupFailed(false); uploadLanded();
      retryTimersRef.current.forEach(clearTimeout); retryTimersRef.current = [];
      setSyncStatus("synced");
      setTimeout(() => setSyncStatus((s) => s !== "syncing" ? "idle" : s), 4000);
      return;
    }
    // COPY-11: the user kept their backup when asked; not a failure. Checked
    // before ERR-02's failure handling, and it ends any retry round already
    // running (owner, session 3): no "will try again", and no retry that
    // would ask again.
    if (result.declined) {
      setBackupFailed(false);
      retryTimersRef.current.forEach(clearTimeout); retryTimersRef.current = [];
      setSyncStatus("idle");
      return;
    }
    if (result.tooLarge) { stopForTooLarge(); return; }
    if (result.ok) {
      emailAsked(false);
      setBackupFailed(false); setBackupTooLarge(false); uploadLanded();
      retryTimersRef.current.forEach(clearTimeout); retryTimersRef.current = [];
      setSyncStatus("synced");
      // Session 8 (owner-approved wording, merged session 9): backed up, but this device
      // couldn't record when; storage, not the network, is the problem.
      if (result.notRecorded) setMergeNotice({ text: PUSH_NOT_RECORDED_NOTICE, showReviewLink: false });
      // fade back to idle after 4 s so the indicator doesn't stay forever
      setTimeout(() => setSyncStatus((s) => s !== "syncing" ? "idle" : s), 4000);
      return;
    }
    // ERR-02: no fade. The failure stays shown until a success clears it.
    setSyncStatus(failedSyncStatus());
    setBackupFailed(true);
    if (!isRetry && retryTimersRef.current.length === 0) {
      retryTimersRef.current = BACKUP_RETRY_MINUTES.map((m) => {
        const t: ReturnType<typeof setTimeout> = setTimeout(() => {
          retryTimersRef.current = retryTimersRef.current.filter((x) => x !== t);
          retryBackupRef.current();
        }, m * 60_000);
        return t;
      });
    }
  }, [persist, stopForNewerBackup, stopForOutdatedBuild, stopForTooLarge, stopForRefusedCredentials, stopForDamagedBackup, stopForEmail, emailAsked, uploadLanded]);

  // TODO 142 (plan B): while a sign-out waits for its upload, the fetch and the retry wait too, so nothing here changes
  // the account but that upload. The fetch comes once the person stays; the retry isn't needed (release, below).
  const signingOutRef = useRef(false);
  const fetchWaitsRef = useRef(false);

  // Retry with the latest data on this device, not the copy that failed.
  useEffect(() => {
    retryBackupRef.current = () => {
      if (signingOutRef.current) return;
      const s = sessionRef.current;
      const d = financialsRef.current;
      if (s && d && syncAllowed(d)) void autoSync(d, s.email, { isRetry: true });
    };
  }, [autoSync]);
  useEffect(() => {
    const onOnline = () => { if (backupFailedRef.current) retryBackupRef.current(); };
    window.addEventListener("online", onOnline);
    const timers = retryTimersRef;
    return () => { window.removeEventListener("online", onOnline); timers.current.forEach(clearTimeout); };
  }, []);

  // 2.4.69 -- identifies which load run is the current one, so a superseded
  // run cannot apply the snapshot it captured before its await.
  //
  // Same purpose as ImportStatement.tsx:65's cancellation ref, and re-armed
  // on setup for the same reason, but a TOKEN rather than a boolean -- the
  // plain boolean form is actively wrong for this effect. There, the ref
  // means "the modal is gone", one in-flight parse, and re-arming on setup
  // undoes StrictMode's simulated cleanup so real parses aren't pre-cancelled.
  // Here StrictMode's double-run IS the failure mechanism: two runs are in
  // flight at once, and a shared boolean re-armed by the second setup would
  // clear the very flag meant to stop the first -- un-cancelling the stale
  // run instead of blocking it. Comparing a per-run token distinguishes
  // "superseded" from "unmounted", which a boolean cannot.
  //
  // Deliberately not a `let cancelled` closure either, though that would also
  // work: staleness here is decided by comparison rather than by a cleanup
  // side effect, so it holds even on a path where cleanup never runs.
  const loadRunRef = useRef(0);

  useEffect(() => {
    // Re-armed on every setup: this run claims the latest token.
    const myRun = ++loadRunRef.current;
    const superseded = () => loadRunRef.current !== myRun;

    const s = getSession();
    if (!s || !hasValidSession()) {
      // A session can outlive its per-tab encryption key (browser restart,
      // or a fresh tab) — treat that as not really signed in rather than
      // proceeding to load/save data without a key. signOut() clears the
      // stale session so the sign-in flow starts clean.
      if (s) signOut();
      router.replace("/sign-in");
      return;
    }
    setSession(s);
    loadData(s.userId).then(async (data) => {
      // A brand-new local account (fresh sign-up, or a fresh browser/device)
      // has nothing to lose, so it's safe to silently try restoring it from
      // the server once — covers "signed up on my phone with the same
      // email, why isn't my data there" without ever risking a real local
      // edit being overwritten (isEmptyFinancials gates that; the
      // hasAutoPulled flag makes it a one-time attempt, not a retry loop).
      if (superseded()) return;
      // Session 11, item 4 (owner): when storage refuses the one-time flag,
      // the page loads without the pull. It used to stop on the throw and
      // stay on its loading screen; and unflagged, a pull would retry on
      // every load. A later load whose flag is stored restores as before.
      const flagged = (id: string) => { try { markAutoPulled(id); return true; } catch { return false; } };
      if (isEmptyFinancials(data) && !hasAutoPulled(s.userId) && flagged(s.userId)) {
        // This pull is the open's fetch (SYNC-1 step 3); don't pull twice.
        lastFetchAtRef.current = Date.now();
        // Session 10 (DI-15 on pulls): its time is recorded once the copy is stored, below.
        const result = await pullFromServer(s.email);
        // The one that matters: `data` was captured before this await, and a
        // newer run has since unlocked the UI. Anything the user typed in the
        // meantime is live state, and applying either branch below would
        // replace the WHOLE financials object with a snapshot that predates
        // it -- not just income, everything written in that window.
        if (superseded()) return;
        // A backup is there but can't be read: said, since the account opens empty here.
        if (!result.ok && result.unreadable) setMergeNotice({ text: result.error, showReviewLink: false });
        if (result.ok && !isEmptyFinancials(result.data)) {
          const pulled = { ...result.data, userName: s.name };
          const stored = await persist(pulled, s.userId);
          if (superseded()) return;
          if (stored) {
            // A time storage refuses isn't recorded: the next push merges (session 10).
            recordRestoreStored(s.userId, result.syncedAt);
            const firstSync = !(await loadSeen(s.userId));
            await saveSeen(s.userId, result.data); // plan H 5b: stored, so recorded
            // Session 7: with no record before, the restored copy's clash records are taken as shown.
            if (firstSync) await takeUnseenClashes(s.userId, result.data, undefined, { firstSync: true });
            setFinancials(pulled);
            return;
          }
          // Couldn't store the restore (persist has said so): show what IS
          // stored rather than a server copy that would vanish on reload.
        }
      }
      if (superseded()) return;
      const local = { ...data, userName: s.name };
      lastSavedRef.current = local;
      setFinancials(local);
    }).catch((err: unknown) => {
      // ERR-04 (approved and merged in session 23, b173718): said at once, with the ways out; see the loading branch.
      if (!superseded()) setLoadFailed(loadFailure(err));
    });
  // Mount-only, and deliberately NOT keyed on `router`.
  //
  // This is a one-shot bootstrap: read the session, load the account, and (for
  // a brand-new one) try the server once. Re-running it is never useful, and
  // `router` is used here only to redirect away when there is no session at
  // all -- a path that ends the effect immediately.
  //
  // Keying on it made correctness depend on useRouter() returning a
  // referentially stable object. next/navigation does, but nothing in this
  // repo enforces that, and the failure mode is silent and unbounded: a new
  // identity per render re-runs the bootstrap on every render, each run
  // replacing financials with a freshly loaded (history-less) snapshot that
  // the monthly-snapshot effect then correctly writes back, re-rendering and
  // starting again. Measured with a hostile mock: 1039 persists in seven
  // seconds, versus 1 with a stable object. Worse, it would be quiet --
  // handleChange re-arms the 2500ms sync debounce on every call, so at loop
  // speed the timer resets faster than it can fire and sync is starved
  // rather than flooded: no push, no error, nothing to notice.
  //
  // page.load-effect-deps.test.tsx mocks useRouter hostilely on purpose and
  // fails if this dependency ever comes back.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Part 3: an undecided account is asked on its next open. "Has a copy" is
  // true if this device has synced before OR the server has a row -- either
  // signal alone can be wrong, and the worse error is withholding "delete"
  // from someone who has a copy. Uploads stay paused until the answer (part
  // 1's gate), so the prompt is not a formality in front of a live upload.
  const undecided = !!financials && !financials.syncChoice;
  const encryptsBackup = useEncryptsBackup(session?.email, undecided);
  useEffect(() => {
    if (!session || !undecided || serverHasCopy !== null) return;
    let live = true;
    checkEmailExists(session.email).then((exists) => {
      if (live) setServerHasCopy(exists || getLastSyncTime() !== null);
    });
    return () => { live = false; };
  }, [session, undecided, serverHasCopy]);

  async function handleBackupChoice(choice: BackupChoice) {
    if (!session || !financials) return;
    setChoosingBackup(true);
    // Not through handleChange: applyBackupChoice has already done the one
    // upload "on" needs, and routing through autoSync would do it again.
    const { data: next, result } = await applyBackupChoice(session.email, financials, choice);
    setFinancials(next);
    await persist(next, session.userId);
    if (result?.unreadable) stopForDamagedBackup();
    if (result?.emailNotConfirmed) { stopForEmail(); setConfirmingEmail(true); }
    setChoosingBackup(false);
  }

  /** The address is confirmed: the upload that waited for it goes. */
  function emailConfirmed() {
    setConfirmingEmail(false);
    emailAsked(false);
    if (session && financialsRef.current) void autoSync(financialsRef.current, session.email);
  }

  /**
   * Resolves false when the change couldn't be stored (and so was undone on screen).
   * `automatic` marks a save ESSA makes on its own (the monthly snapshot, the
   * 30-day purge): it leaves the indicator alone, so a fetch failure reported
   * on open isn't cleared before it is seen.
   */
  async function handleChange(updated: LocalFinancials, { automatic = false } = {}): Promise<boolean> {
    if (!session) return false;
    const before = financialsRef.current;
    financialsRef.current = updated;
    setFinancials(updated);
    // ERR-01: nothing was stored, so there's nothing to back up either.
    savingRef.current++;
    const stored = await persist(updated, session.userId);
    savingRef.current--;
    if (!stored) return false;
    const closed = before ? closedCyclesChanged(before, updated) : [];
    if (closed.length > 0) setClosedNotice(CLOSED_TOTALS_SENTENCE(closed.map(closeLabelLong)));
    if (signingOutRef.current) return true; // TODO 142: the sign-out uploads it, or release() does

    // Debounced auto-sync: reset the timer on every change
    if (syncTimer.current) clearTimeout(syncTimer.current);
    // Encrypted server backup: sealed now, so the upload sent if the page goes away can carry it.
    if (session.email && syncAllowed(updated)) void sealAheadForServer(session.email, updated);
    if (syncAllowed(updated)) setUploadOwed(true);
    if (!automatic) setSyncStatus("idle"); // clear stale status while user is still typing
    syncTimer.current = setTimeout(() => {
      // Cleared when it fires, so "an upload is pending" can be read off it (runFetch).
      syncTimer.current = null;
      const s = sessionRef.current;
      if (s) autoSync(updated, s.email);
    }, SYNC_DEBOUNCE_MS);
    return true;
  }

  /**
   * SYNC-1 step 3 (DI-10): with backup on, fetch the server's copy and merge
   * it in, when ESSA opens and when it comes back into view, at most once a
   * minute. Before this, a second device picked up nothing until its own
   * next edit.
   *
   * Quiet: no "syncing" while it waits (Render can take 30 s to wake), and a
   * failure only flashes "Offline" or "Couldn't reach backup" the way an
   * upload's does (failedSyncStatus). No copy on the
   * server is not a failure. It pushes only when the merged copy holds
   * something the server lacks (fetchAndMerge's `serverBehind`), and an
   * upload already pending is sent now with the merged copy instead of the
   * older one it was holding.
   */
  const runFetch = useCallback(async () => {
    const s = sessionRef.current;
    const local = financialsRef.current;
    // 2.4.153's gate: no request at all unless backup is on.
    if (!s || !local || !syncAllowed(local)) return;
    if (newerBackupRef.current) return; // travel slice 0: stopped until reloaded
    if (refusedHere()) return; // SEC-07 amended: stopped until a sign-in here
    if (signingOutRef.current) { fetchWaitsRef.current = true; return; }
    if (fetchingRef.current || Date.now() - lastFetchAtRef.current < FETCH_MIN_INTERVAL_MS) return;
    fetchingRef.current = true;
    lastFetchAtRef.current = Date.now();
    try {
      const sameAccount = () => sessionRef.current?.userId === s.userId;
      const r = await fetchAndMerge(s.email, () => {
        if (signingOutRef.current) { fetchWaitsRef.current = true; return null; } // one already on its way
        return sameAccount() ? financialsRef.current : null;
      });
      if (!sameAccount()) return;
      if (!r.ok) {
        // Travel slice 0: a backup from newer code isn't merged; not a failure. This device stops syncing and says so.
        if (r.newerVersion) { stopForNewerBackup(); return; }
        if (r.credentialsRefused) { stopForRefusedCredentials(); return; }
        if (r.unreadable) { stopForDamagedBackup(); return; }
        if (r.notFound) setBackupDamaged(false);
        if (!r.notFound) {
          const failed = failedSyncStatus();
          setSyncStatus((st) => (st === "idle" ? failed : st));
          setTimeout(() => setSyncStatus((st) => (st === failed ? "idle" : st)), 4000);
        }
        return;
      }
      setBackupDamaged(false);
      emailAsked(false);
      if (r.skipped) return;
      if (r.localChanged) {
        financialsRef.current = r.mergedData;
        setFinancials(r.mergedData);
        if (!(await persist(r.mergedData, s.userId))) return;
      }
      // Plan H 5b: this device now holds the fetched copy (merged in, and
      // stored), so it is the last sync the next merge compares against.
      await saveSeen(s.userId, r.serverCopy);
      setSyncsRecorded((n) => n + 1);
      if (r.serverBehind || syncTimer.current) {
        if (syncTimer.current) { clearTimeout(syncTimer.current); syncTimer.current = null; }
        void autoSync(r.mergedData, s.email);
      }
      // What arrived, conflicts, changes both devices made that this device
      // hasn't shown (plan H 5d: settled here or on the other device), replaced
      // closes, and on a first merge with no record, what may differ.
      const named = await takeUnseenClashes(s.userId, r.mergedData, undefined, { firstSync: r.firstSync });
      const notice = buildMergeNoticeText(r.addedFromServer, r.conflictDetails, named, r.replacedCloses, r.nonTransactionDivergence ?? [], r.closedEdits ?? [], r.resetElsewhere);
      if (notice.text) setMergeNotice(notice);
    } finally {
      fetchingRef.current = false;
    }
  }, [persist, autoSync, stopForNewerBackup, stopForRefusedCredentials, stopForDamagedBackup, emailAsked]);

  // Bill paid with (docs/plans/bill-paid-with.md): before a payment is logged for a bill that doesn't say how it's paid,
  // PaidWithDialog asks. The answer is the account as it is by then, with the choice kept on the bill; null when the
  // person backs out, and then nothing is logged.
  const [paidWithAsk, setPaidWithAsk] = useState<{ bill: StoredRecurring; about: string; answer: (way: PaidWith | null) => void } | null>(null);
  async function askPaidWith(bill: StoredRecurring, dueDate: Date): Promise<LocalFinancials | null> {
    const amount = financials ? recurringAmountDue(bill, financials.transactions, financials) : bill.amount;
    const way = await new Promise<PaidWith | null>((answer) => {
      setPaidWithAsk({ bill, about: t("{amount}, due {day}", { amount: fmtCur(amount, bill.currency), day: fmtDate(dueDate.toISOString().slice(0, 10)) }), answer });
    });
    setPaidWithAsk(null);
    return way && financialsRef.current ? rememberPaidWith(financialsRef.current, bill.id, way) : null;
  }

  // Confirms a recurring item's oldest outstanding cycle (Phase 2.5.3) --
  // the FIFO target nextConfirmTarget resolves, whether that's an overdue
  // backlog entry or the plain next occurrence. Shared by every confirm
  // surface (Overview's chip, InputPanel's row) so they can't independently
  // drift on what "confirm" means -- exactly the class of cross-screen
  // disagreement this project has already been burned by once.
  // `paidDate` (2.4.30, finding A) is optional -- when the caller doesn't
  // offer a choice (Overview's quick-confirm), it's left undefined and
  // buildRecurringConfirmLog defaults it to the due date, unchanged from
  // before.
  // Session 31: truthy when the payment was stored (the due-date reminder says "Logged" only then): how it was paid.
  async function handleConfirmRecurringPayment(recurringId: string, paidDate?: Date): Promise<PaidWith | false> {
    if (!financials) return false;
    if (loggingRecurringRef.current.has(recurringId)) return false; // already in flight
    const rec = financials.recurring.find((r) => r.id === recurringId);
    if (!rec) return false;
    const target = nextConfirmTarget(rec, financials.transactions, financials, todayCalendarDay());
    if (!target) return false; // nothing left to confirm
    loggingRecurringRef.current.add(recurringId);
    setLoggingRecurringIds(new Set(loggingRecurringRef.current));
    try {
      const data = mustAskPaidWith(rec, financials.cards) ? await askPaidWith(rec, target.dueDate) : financials;
      const bill = data?.recurring.find((r) => r.id === recurringId);
      if (!data || !bill) return false;
      // The same payment as was asked about: another device may have logged it while the question was open.
      if (nextConfirmTarget(bill, data.transactions, data, todayCalendarDay())?.dueDate.getTime() !== target.dueDate.getTime()) return false;
      const result = buildRecurringConfirmLog(bill, lbpRateOf(data), target.dueDate, paidDate, recurringAmountDue(bill, data.transactions, data));
      if (!result) return false; // TODO 152: a missing amount writes no entry
      const stored = await handleChange({
        ...data,
        transactions: [result.tx, ...data.transactions],
      });
      if (!stored) return false; // not kept, so never show "Confirmed"
      // Brief "Confirmed" state (2.4.30, finding 3) -- cleared on its own
      // timer, not tied to the next render, so it's visible even though the
      // button's own target has already moved on to the next cycle.
      const existingTimer = justConfirmedTimers.current.get(recurringId);
      if (existingTimer) clearTimeout(existingTimer);
      setJustConfirmedIds((prev) => new Set(prev).add(recurringId));
      justConfirmedTimers.current.set(recurringId, setTimeout(() => {
        setJustConfirmedIds((prev) => { const next = new Set(prev); next.delete(recurringId); return next; });
        justConfirmedTimers.current.delete(recurringId);
      }, 1600));
      return billPayment(bill);
    } finally {
      loggingRecurringRef.current.delete(recurringId);
      setLoggingRecurringIds(new Set(loggingRecurringRef.current));
    }
  }

  // Confirms one specific pre-cutover cycle from pendingBackfillCycles
  // (2.4.31) -- unlike handleConfirmRecurringPayment, the caller already
  // knows exactly which cycle (from the item's own detail view), so there's
  // no nextConfirmTarget resolution here, just building and logging the
  // transaction for that exact historical due date. Dates the transaction
  // to that due date, not today (buildRecurringConfirmLog's default
  // paidDate), the same way any other confirm does.
  async function handleBackfillRecurringCycle(recurringId: string, dueDate: Date) {
    if (!financials) return;
    const key = `${recurringId}:${dueDate.toISOString().slice(0, 10)}`;
    if (backfillingRef.current.has(key)) return; // already in flight
    const rec = financials.recurring.find((r) => r.id === recurringId);
    if (!rec) return;
    backfillingRef.current.add(key);
    setBackfillingIds(new Set(backfillingRef.current));
    try {
      const data = mustAskPaidWith(rec, financials.cards) ? await askPaidWith(rec, dueDate) : financials;
      const bill = data?.recurring.find((r) => r.id === recurringId);
      if (!data || !bill || isCycleConfirmed(bill, dueDate, data.transactions)) return;
      const result = buildRecurringConfirmLog(bill, lbpRateOf(data), dueDate, dueDate, recurringAmountDue(bill, data.transactions, data));
      if (!result) return; // TODO 152: a missing amount writes no entry
      await handleChange({ ...data, transactions: [result.tx, ...data.transactions] });
    } finally {
      backfillingRef.current.delete(key);
      setBackfillingIds(new Set(backfillingRef.current));
    }
  }

  // TODO 121 (session 63; approved by the owner, session 64): the reminder's "Already logged" links the row the person logged by
  // hand to the cycle it asks about, through handleChange like any edit; linkLoggedEntry re-checks that the cycle is
  // still the one asked about and the row still the one offered. Undo takes the link off. True when stored.
  async function handleLinkLoggedEntry(recurringId: string, txId: string, dueDate: string): Promise<boolean> {
    if (!financials) return false;
    const next = linkLoggedEntry(financials, recurringId, txId, dueDate, todayCalendarDay());
    return next ? handleChange(next) : false;
  }
  async function handleUnlinkLoggedEntry(recurringId: string, txId: string, dueDate: string): Promise<boolean> {
    if (!financials) return false;
    const next = unlinkLoggedEntry(financials, recurringId, txId, dueDate);
    return next ? handleChange(next) : false;
  }

  function handleDismissRecurringModelNotice() {
    if (!financials) return;
    handleChange({ ...financials, recurringModelNoticeSeen: true });
  }

  // TODO 142 (plan B): what isn't backed up yet is uploaded first (components/useSignOut.tsx).
  const oweRef = useRef(false);
  const { signOut: handleSignOut, dialog: signOutDialog } = useSignOut({
    session,
    copy: () => financialsRef.current,
    owes: () => (oweRef.current = syncTimer.current !== null || savingRef.current > 0 || backupFailedRef.current),
    stopped: () => newerBackupRef.current || !financialsRef.current || !syncAllowed(financialsRef.current),
    // TODO 149 (F2): a refused password isn't "stopped": with something not backed up, it's said (B-S8).
    refused: refusedHere,
    hold: () => {
      signingOutRef.current = true;
      if (syncTimer.current) { clearTimeout(syncTimer.current); syncTimer.current = null; }
    },
    release: (landed) => {
      signingOutRef.current = false;
      const s = sessionRef.current;
      if (!s) return;
      if (refusedHere()) { stopForRefusedCredentials({ stay: true }); return; } // the sign-out's upload found it
      // What still isn't backed up is uploaded as any change is: in 2.5 seconds, or with the next edit's.
      syncTimer.current = setTimeout(async () => {
        syncTimer.current = null;
        const d = financialsRef.current;
        if (d && !landed() && (oweRef.current || await isBehind(s.userId, d).catch(() => true))) void autoSync(d, s.email);
      }, SYNC_DEBOUNCE_MS);
      if (fetchWaitsRef.current) { fetchWaitsRef.current = false; lastFetchAtRef.current = 0; void runFetch(); }
    },
    // TODO 149 (D): the sign-out's upload got through with the copy this page still holds, so nothing of it is owed:
    // the "aren't backed up yet" notice and its retries go, as after any upload that lands. A change made since owes
    // its own upload, and keeps them.
    backedUp: (copy) => {
      if (financialsRef.current !== copy) return;
      setBackupFailed(false); setBackupTooLarge(false); uploadLanded();
      retryTimersRef.current.forEach(clearTimeout); retryTimersRef.current = [];
      setSyncStatus((s) => (s === "syncing" ? s : "idle"));
    },
    // The page stops as its own refused upload would (the mark may not have been kept); it says so once the person stays.
    onRefused: () => { syncRefusedRef.current = true; },
  });
  function handleProfile() { router.push("/profile"); }

  const dashboardData = useMemo(() => (financials ? computeDashboard(financials) : null), [financials]);
  // TODO 121: the row already logged for each cycle the reminder can ask about (TODO 124: and the Overview's chips
  // and Recurring's due lines, which list the same renewals).
  const loggedFound = useMemo(() => (financials && dashboardData ? loggedEntries(financials, dashboardData.upcomingRenewals) : {}), [financials, dashboardData]);

  // Persist monthly snapshots (net worth, income, LBP rate) so past months
  // can be judged against what was actually true then, not whatever these
  // settings are today. computeDashboard stays pure/side-effect-free — this
  // is the one place that writes snapshots back, and only when something's
  // actually stale (new month, or this month's value changed), so it can't loop.
  useEffect(() => {
    if (!financials || !dashboardData) return;
    // A refused save puts financials back to the last stored state, which is
    // stale here again; without this, that would retry the refused write on
    // every render (persist's autoWritesPaused).
    if (autoWritesPausedRef.current) return;
    // AUDIT 2.4.170 (session 64): an edit landed after this render and before
    // this effect. Writing this render's copy would put it out of sight and out
    // of storage; its own render runs this effect again, on top of it.
    if (financialsRef.current !== financials) return;
    const now = new Date();
    // The one write path for all four histories, and now the one place their
    // two key spaces are distinguished. Identical strings at startDay 1; the
    // TYPES differ, which is what stops a future edit from keying
    // netWorthHistory by cycle or the other three by calendar (2.4.87).
    const cycleYm = currentCycleKey(now, paydayOf(financials));
    const calendarYm = calendarKeyForDate(now);

    // Plan H 5b: the snapshot is each entry's only writer, so it stamps the
    // entry with when (`at`): two devices' different entries for one cycle
    // order by it. It never stamps a setting or a record.
    const at = new Date().toISOString();
    function snapshot<K extends string, V extends number | null>(history: { ym: K; value: V; at?: string }[] | undefined, ym: K, value: number) {
      const h = history ?? [];
      // TODO 150: a figure that isn't a number never equals itself, so it was stored again after every save, without end.
      if (!Number.isFinite(value) || h.find((e) => e.ym === ym)?.value === value) return h;
      return [...h.filter((e) => e.ym !== ym), { ym, value, at }]
        .sort((a, b) => a.ym.localeCompare(b.ym))
        .slice(-24);
    }

    // TODO 152, PR B (owner, 2026-12-02, M5: "not stored until fixed (gap)"): while a figure net worth counts is missing, the
    // month is stored as missing (null), never as a total short of it. Written once; the chart and "last month" skip it
    // (storedMonths); fixed in the month, the snapshot above writes its figure over it.
    function snapshotMissing<K extends string>(history: { ym: K; value: number | null; at?: string }[] | undefined, ym: K) {
      const h = history ?? [];
      if (h.some((e) => e.ym === ym && e.value === null)) return h;
      return [...h.filter((e) => e.ym !== ym), { ym, value: null, at }]
        .sort((a, b) => a.ym.localeCompare(b.ym))
        .slice(-24);
    }

    // TODO 152, PR B3b (owner, 2026-12-03: N1, N2, addition 2): this month's figure with its mark, the names of the entries
    // net worth leaves out as its line reads them (notCounted.netWorthEntries), [] when none: an updated build always writes
    // the key, so a row without it was written before B3b or by an older build, and gets one here. Written together and
    // rewritten whenever either changes: fixed within the month, the list empties and the figure takes the amount. Only this
    // month: a past month, marked or not, is never rewritten (its figure is still short of what it left out).
    function snapshotMarked<K extends string>(history: { ym: K; value: number | null; at?: string; leftOut?: string[] }[] | undefined, ym: K, value: number, leftOut: readonly string[]) {
      const h = history ?? [];
      if (!Number.isFinite(value)) return h;
      const e = h.find((x) => x.ym === ym);
      const same = !!e && e.value === value && Array.isArray(e.leftOut) && e.leftOut.length === leftOut.length && e.leftOut.every((n, i) => n === leftOut[i]);
      if (same) return h;
      return [...h.filter((x) => x.ym !== ym), { ym, value, at, leftOut: [...leftOut] }]
        .sort((a, b) => a.ym.localeCompare(b.ym))
        .slice(-24);
    }

    function snapshotBudgetPct(
      history: CycleHistory<{ needs: number; wants: number; savings: number }> | undefined,
      ym: CycleKey,
      pct: { needs: number; wants: number; savings: number },
    ) {
      const h = history ?? [];
      const existing = h.find((e) => e.ym === ym);
      if (existing && existing.needs === pct.needs && existing.wants === pct.wants && existing.savings === pct.savings) return h;
      return [...h.filter((e) => e.ym !== ym), { ym, ...pct, at }]
        .sort((a, b) => a.ym.localeCompare(b.ym))
        .slice(-24);
    }

    const updatedNetWorth  = dashboardData.notCounted.netWorth.length > 0
      ? snapshotMissing(financials.netWorthHistory, calendarYm)
      : snapshotMarked(financials.netWorthHistory, calendarYm, dashboardData.netWorth.total, dashboardData.notCounted.netWorthEntries);
    // 2.4.105: a zero income is never recorded. Clearing the field yields
    // `parseFloat("") || 0`, and a transient zero held across a cycle
    // boundary becomes that cycle's permanent recorded income -- the entry
    // is only ever written for the CURRENT key, so nothing revisits it.
    //
    // This does NOT distinguish a transient zero from a genuine one; they
    // are the same value by the same path with no marker. It declines to
    // record either, which matches how every other consumer already reads 0
    // -- as unconfigured, not as an income level (Setup's "set your monthly
    // income to unlock", incomeSafe's floor of 1, and the savings-streak
    // comment bundling "between jobs" with "not yet re-entered").
    //
    // A refusal to WRITE, never a removal: an existing entry stands. And
    // absence is not a gap -- valueForMonth resolves a keyless cycle to the
    // most recent earlier figure, so a genuinely income-less cycle inherits
    // the prior one. That trade is asserted in page.income-snapshot.test.tsx
    // rather than left to be discovered.
    // NB `financials.incomeHistory` verbatim, NOT `?? []`: the no-op guard
    // below compares by REFERENCE, so returning a fresh [] for an account
    // whose history is still undefined would read as "changed" on every
    // render and persist in a loop -- the exact shape 2.4.84's test guards.
    // COVERAGE GAP, not a defect: that regression test seeds a fixture whose
    // history is already populated, so it would NOT have caught a fresh-array
    // return on the undefined path. Anything added to this block that returns
    // a new object/array on a no-change path needs its own test at an
    // undefined history, because the existing loop guard will not see it.
    const updatedIncome    = financials.income === 0
      ? financials.incomeHistory
      : snapshot(financials.incomeHistory, cycleYm, financials.income);
    const updatedLbpRate   = snapshot(financials.lbpRateHistory, cycleYm, financials.lbpRate);
    const updatedBudgetPct = snapshotBudgetPct(financials.budgetRuleHistory, cycleYm, dashboardData.budgetTargetPct);

    if (updatedNetWorth === financials.netWorthHistory
      && updatedIncome === financials.incomeHistory
      && updatedLbpRate === financials.lbpRateHistory
      && updatedBudgetPct === financials.budgetRuleHistory) return;

    handleChange({
      ...financials,
      netWorthHistory: updatedNetWorth,
      incomeHistory: updatedIncome,
      lbpRateHistory: updatedLbpRate,
      budgetRuleHistory: updatedBudgetPct,
    }, { automatic: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [financials, dashboardData]);

  // 30-day retention for soft-deleted transactions (2026-09-01) -- checked
  // opportunistically on load, same shape as the snapshot effect above, not
  // a background timer (there's no process running when the app isn't
  // open). autoPurgeExpired returns the same array reference when nothing
  // needs purging, so this can't loop.
  useEffect(() => {
    if (!financials || autoWritesPausedRef.current) return; // same guard as the snapshot effect
    // AUDIT 2.4.174 (session 65): the snapshot's guard too (2.4.170). A newer
    // copy was handed over after this render -- an edit, or the snapshot just
    // above in this same flush -- and this render's copy would replace it. Its
    // own render runs this effect again, on top of it.
    if (financialsRef.current !== financials) return;
    const purged = autoPurgeExpired(financials.transactions);
    const kept = unexpiredDeleted(financials.recentlyDeleted); // the same 30 days for deleted goals, debts, bills...
    if (purged === financials.transactions && kept === financials.recentlyDeleted) return;
    handleChange({ ...financials, transactions: purged, ...(kept === financials.recentlyDeleted ? {} : { recentlyDeleted: kept }) }, { automatic: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [financials]);

  // If the initial session/data load hangs (a stuck decrypt, a slow or
  // failed auto-pull, anything), the loading branch below used to spin
  // forever with no indication anything was wrong. This flips 8s after
  // loading starts, and back off the moment loading actually finishes, so
  // a normal fast load never shows it.
  const loaded = !!(session && financials && dashboardData);
  // Quick cash logging: Home's "Log cash", the evening nudge (an event) and the home-screen shortcut (/?log=cash).
  useEffect(() => {
    if (!loaded) return;
    const open = () => { setScreen("finances"); setCashEntrySignal((n) => n + 1); };
    if (takeLogCashFromAddress()) open();
    window.addEventListener(LOG_CASH_EVENT, open);
    return () => window.removeEventListener(LOG_CASH_EVENT, open);
  }, [loaded]);
  const [loadingTooLong, setLoadingTooLong] = useState(false);
  useEffect(() => {
    if (loaded) { setLoadingTooLong(false); return; }
    const t = setTimeout(() => setLoadingTooLong(true), 8000);
    return () => clearTimeout(t);
  }, [loaded]);

  // A11Y-07 (session 22; approved and merged in session 23, b173718): screens are state, not routes, so nothing told a
  // screen reader the screen had changed, and every one had the same title. Each
  // screen now titles the page with its nav label, and a change of screen is
  // announced. Opening the app isn't announced, only a change.
  const [screenAnnounced, setScreenAnnounced] = useState("");
  const firstScreenRef = useRef(true);
  useEffect(() => {
    if (!loaded) return;
    const label = NAV.find((n) => n.key === screen)?.label ?? t("Overview");
    document.title = `${label} · ESSA`;
    if (firstScreenRef.current) { firstScreenRef.current = false; return; }
    setScreenAnnounced(t("Showing {screen}", { screen: label }));
  }, [screen, loaded]);

  // Every screen shares one scrolling area: a new one starts at its top, not where the last was scrolled to. Before
  // paint, and before a screen's own effects, so Log cash can still bring its amount box into view.
  useLayoutEffect(() => { if (mainScrollEl.current) mainScrollEl.current.scrollTop = 0; }, [screen]);

  // SYNC-1 step 3: fetch once the account has loaded with backup on (and when
  // backup is turned on), and whenever ESSA comes back into view. runFetch
  // holds the gate and the once-a-minute limit.
  const backupOn = !!financials && syncAllowed(financials);
  const backupState = useBackupState({
    userId: session?.userId ?? null, data: financials, on: backupOn, stopped: syncRefused || newerBackup || backupTooLarge || backupDamaged,
    owed: uploadOwed, syncs: syncsRecorded, shown: screen === "finances",
  });
  // App plan item 4: the phone app's reminders follow the data (nothing on the website, nothing until turned on).
  usePhoneReminders(loaded ? session?.userId ?? null : null, loaded ? financials : null, backupOn);
  useEffect(() => {
    if (loaded && backupOn) void runFetch();
  }, [loaded, backupOn, runFetch]);
  // Plan H 5d: with backup on, the fetch on open says any change both devices
  // made that this device hasn't shown. With it off there is no fetch, so the
  // copy this device opened with (a restore, a sign-in) is checked once here.
  const clashCheckRef = useRef<string | null>(null);
  useEffect(() => {
    const s = sessionRef.current;
    if (!loaded || backupOn || !s || !financials || clashCheckRef.current === s.userId) return;
    clashCheckRef.current = s.userId;
    void takeUnseenClashes(s.userId, financials).then((named) => {
      const notice = buildMergeNoticeText(0, [], named);
      if (notice.text) setMergeNotice(notice);
    });
  }, [loaded, backupOn, financials]);
  // TODO 137 (owner, 2026-12-09, A): what's owed goes at once when the page goes away: an edit's upload still waiting
  // its 2.5 s, or a failed upload waiting for its retry. It's the copy last stored on this device, through every gate
  // autoSync has, sent so its request starts inside the event (lib/leavingUpload.ts). Kept registered when Home
  // closes, so an upload still waiting goes when the tab does; the next Home replaces it.
  useEffect(() => {
    whenLeaving(() => {
      const s = sessionRef.current;
      if (!s || getSession()?.userId !== s.userId) return; // signed out, or another account since
      if (signingOutRef.current) return; // TODO 142: the sign-out uploads it
      const waiting = syncTimer.current !== null;
      if (!waiting && !backupFailedRef.current) return; // nothing owed
      // A save in flight isn't stored yet (ERR-01): the copy last stored, else the one opened.
      const d = lastSavedRef.current ?? (savingRef.current === 0 ? financialsRef.current : null);
      if (!d) return;
      if (waiting) { clearTimeout(syncTimer.current!); syncTimer.current = null; }
      void autoSync(d, s.email, { leaving: true, isRetry: !waiting });
    });
  }, [autoSync]);
  useEffect(() => {
    const onReturn = () => { if (document.visibilityState === "visible") void runFetch(); };
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [runFetch]);

  if (!loaded) {
    return (
      <div className="min-h-screen flex flex-col" style={{ background: T.ink }}>
        <div className="flex flex-1 overflow-hidden">
          {!loadFailed && <div className="hidden md:block flex-shrink-0 animate-pulse" style={{ width: 220, background: T.panel, borderInlineEnd: `1px solid ${T.line}` }} />}
          <div ref={loadingScrollRef} className="flex-1 overflow-y-auto px-4 py-8 md:px-10">
            <div className="max-w-3xl mx-auto space-y-6">
              <div className="flex items-center gap-3">
                <Signet size={40} />
                {!loadFailed && <div className="animate-pulse rounded-lg" style={{ width: 120, height: 16, background: T.panel }} />}
              </div>
              {!loadFailed && <>
              <div className="animate-pulse rounded-2xl" style={{ height: 120, background: T.panel, border: `1px solid ${T.line}` }} />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="animate-pulse rounded-2xl" style={{ height: 88, background: T.panel, border: `1px solid ${T.line}` }} />
                ))}
              </div>
              <div className="animate-pulse rounded-2xl" style={{ height: 200, background: T.panel, border: `1px solid ${T.line}` }} />
              </>}
            </div>
          </div>
        </div>
        {loadFailed ? (
          <div
            role="alert"
            className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 max-w-sm w-[calc(100%-2rem)] rounded-2xl px-5 py-4 text-center shadow-2xl"
            style={{ background: T.panel, border: `1px solid ${T.coral}` }}
          >
            <p className="text-sm" style={{ color: T.text }}>{said(loadFailed.title)}</p>
            <p className="text-xs mt-1" style={{ color: T.mute }}>{said(loadFailed.next)}</p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <Link href="/profile" className="px-4 py-2 rounded-xl text-xs font-semibold transition-all hover:opacity-90" style={{ background: T.jade, color: T.ink }}>
                {t("Open Profile")}
              </Link>
              <button
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-xl text-xs font-semibold transition-all hover:opacity-80"
                style={{ color: T.text, border: `1px solid ${T.line}` }}
              >
                {t("Reload the page")}
              </button>
            </div>
          </div>
        ) : loadingTooLong && (
          <div
            className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 max-w-sm w-[calc(100%-2rem)] rounded-2xl px-5 py-4 text-center shadow-2xl"
            style={{ background: T.panel, border: `1px solid ${T.line}` }}
          >
            <p className="text-sm" style={{ color: T.text }}>{t("This is taking longer than expected.")}</p>
            <p className="text-xs mt-1" style={{ color: T.mute }}>{t("Your data hasn't been touched — it's still safe in your browser. A slow connection or a stuck tab can cause this.")}</p>
            <button
              onClick={() => window.location.reload()}
              className="mt-3 px-4 py-2 rounded-xl text-xs font-semibold transition-all hover:opacity-90"
              style={{ background: T.jade, color: T.ink }}
            >
              {t("Reload the page")}
            </button>
          </div>
        )}
      </div>
    );
  }

  // Session 52 (owner, R8): where a backup notice sits. Below md it is in the page's flow, under the top bar, and
  // pushes the screen down; from md up it is fixed at the top right, as before. Session 53 (owner): with a save
  // error showing too it stays in the flow below md, under the save error (also in the flow); from md up it is
  // stacked under the save error, as before. Session 54 (owner): the sync-refused notice takes it too.
  // Session 55 (owner): from md up the notices' region is the fixed box (a column), so two notices stack, the
  // sync-refused one first; they shared one spot, one over the other. A notice only drops its phone margins there.
  const backupNoticePlace = `mx-4 mt-3 md:mx-0 md:mt-0 md:shadow-2xl`;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100dvh", background: T.ink }}>

      {/* Mobile header */}
      <TopBar session={session} onProfile={handleProfile} onSignOut={handleSignOut} syncStatus={syncStatus} />
      {/* A11Y-03: the sync status, in the indicator's own long labels, for a
          screen reader; the dot alone says nothing to one. */}
      <span role="status" className="sr-only">{syncStatus !== "idle" ? syncStatusLongLabel(syncStatus) : ""}</span>
      {/* PWA P3 (owner-approved wording, 2026-11-05): while the device is offline. */}
      <OfflineNotice backsUp={backupRetriesOnReconnect({ backupOn, syncRefused, newerBackup, backupTooLarge, backupDamaged, emailNeeded })} />

      {/* ERR-01: a save that failed, said plainly. At the top so it can't sit
          under the merge notice; not auto-dismissed, for the same reason.
          Session 53 (owner): below md it is in the page's flow, here, above the backup notices (it floated
          over the screen, and over a backup notice in the flow); from md up it is fixed at the top right. */}
      {saveError && (
        <div
          role="alert"
          className="mx-4 mt-3 flex-shrink-0 md:mx-0 md:mt-0 md:fixed md:top-4 md:start-auto md:end-4 md:max-w-md md:shadow-2xl md:z-50 rounded-2xl px-4 py-3.5 flex items-start gap-3"
          style={{ background: T.panel, border: `1px solid ${T.coral}` }}
        >
          <span className="text-sm flex-1" style={{ color: T.text }}>
            <strong style={{ color: T.coral }}>{t("Couldn't save on this device.")}</strong>{" "}
            {saveError} {t("Anything that wasn't saved has been undone, so the screen shows only what's stored.")}
          </span>
          <button
            onClick={() => setSaveError(null)}
            aria-label={t("Dismiss save error")}
            className="flex-shrink-0 text-xs px-1.5 py-0.5 rounded-lg transition-opacity"
            style={{ color: T.mute }}
          >
            ✕
          </button>
        </div>
      )}

      {/* ERR-02: a failed backup, until the next success. Owner-approved wording
          (merged in session 3). In a live region that's always on the page
          (A11Y-03), below the save error when both show.
          Session 52 (owner, R8): the region sits here, under the top bar and the offline strip, so that on a
          phone the two backup notices are in the page's flow (they floated over every screen). */}
      <div role="status" className={`flex-shrink-0 md:fixed ${saveError ? "md:top-[7.5rem]" : "md:top-4"} md:end-4 md:max-w-md md:z-50 md:flex md:flex-col md:gap-3`}>
        {/* Session 54 (owner): on a phone in the page's flow, under the save error and above a backup notice
            (it floated, and could cover one); from md up fixed at the top right, as before. The backup notices'
            placement: "Backup has stopped on this device" is one of them. */}
        {syncRefused && (
          <div
            className={`${backupNoticePlace} rounded-2xl px-4 py-3.5`}
            style={{ background: T.panel, border: `1px solid ${T.brass}` }}
          >
            {/* SEC-07 amended (session 26, item 2): the owner's wording (session 27). */}
            <span className="text-sm" style={{ color: T.text }}>{said(isBackupSealedElsewhere(session?.userId) ? SEALED_ELSEWHERE_MESSAGE : SYNC_REFUSED_MESSAGE)}</span>
          </div>
        )}
        {backupDamaged && backupOn && (
          <div
            className={`${backupNoticePlace} rounded-2xl px-4 py-3.5`}
            style={{ background: T.panel, border: `1px solid ${T.brass}` }}
          >
            <span className="text-sm" style={{ color: T.text }}>{said(BACKUP_DAMAGED_STOP)}</span>
          </div>
        )}
        {emailNeeded && backupOn && (
          <div
            className={`${backupNoticePlace} rounded-2xl px-4 py-3.5 flex items-start gap-3`}
            style={{ background: T.panel, border: `1px solid ${T.brass}` }}
          >
            <span className="text-sm flex-1" style={{ color: T.text }}>{EMAIL_CODE.backupWaits}</span>
            <button
              onClick={() => setConfirmingEmail(true)}
              className="flex-shrink-0 text-xs font-semibold px-2.5 py-1 rounded-lg transition-opacity"
              style={{ color: T.brass, border: `1px solid ${T.brass}40` }}
            >
              {EMAIL_CODE.open}
            </button>
          </div>
        )}
        {backupTooLarge && (
          <div
            className={`${backupNoticePlace} rounded-2xl px-4 py-3.5`}
            style={{ background: T.panel, border: `1px solid ${T.brass}` }}
          >
            {/* ERR-03 (session 22; approved and merged in session 23, b173718) */}
            <span className="text-sm" style={{ color: T.text }}>
              {t("Your latest changes can't be backed up: your data is larger than the 2 MB the server can hold. They're safe on this device. Export a copy from Profile to keep one safe.")}
            </span>
          </div>
        )}
        {backupFailed && !backupNoticeDismissed && (
          <div
            className={`${backupNoticePlace} rounded-2xl px-4 py-3.5 flex items-start gap-3`}
            style={{ background: T.panel, border: `1px solid ${T.brass}` }}
          >
            <span className="text-sm flex-1" style={{ color: T.text }}>
              {t("Your latest changes aren't backed up yet. They're safe on this device, and ESSA will try again.")}
            </span>
            <button
              onClick={() => retryBackupRef.current()}
              className="flex-shrink-0 text-xs font-semibold px-2.5 py-1 rounded-lg transition-opacity"
              style={{ color: T.brass, border: `1px solid ${T.brass}40` }}
            >
              {t("Try again")}
            </button>
            <button
              onClick={() => setBackupNoticeDismissed(true)}
              aria-label={t("Dismiss")}
              className="flex-shrink-0 text-xs px-1.5 py-0.5 rounded-lg transition-opacity"
              style={{ color: T.mute }}
            >
              ✕
            </button>
          </div>
        )}
      </div>


      {/* Body row */}
      <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>

        {/* Desktop sidebar */}
        <Sidebar
          screen={screen} setScreen={setScreen}
          session={session} onProfile={handleProfile}
          syncStatus={syncStatus}
        />

        {/* Main content */}
        <div ref={mainScrollRef} style={{ flex: 1, overflowY: "auto" }}>
          {newerBackup && (
            <div role="alert" className="mx-4 mt-4 md:mx-10 rounded-2xl px-4 py-3.5" style={{ background: T.panel, border: `1px solid ${T.brass}60` }}>
              <p className="text-sm" style={{ color: T.text }}>{said(outdatedBuild ? syncStopText("outdated", OUTDATED_BUILD_MESSAGE) : syncStopText("newer", NEWER_BACKUP_MESSAGE))}</p>
            </div>
          )}
          {/* App plan item 7: in the phone app a reload can't update ESSA, so the stop also opens a screen that links to
              Google Play (components/AppUpdateScreen.tsx). */}
          {newerBackup && isAppBuild() && <AppUpdateScreen kind={outdatedBuild ? "outdated" : "newer"} />}
          {/* ESSA Test only (docs/plans/android-test-build.md): a newer test file is ready. Nothing in any other build. */}
          <TestAppNotice />
          {/* What's new (docs/plans/whats-new.md): once after an update; decided when the data is first here. */}
          <WhatsNew hasData={!isEmptyFinancials(financials)} blocked={newerBackup && isAppBuild()} />
          {/* The due-date reminder (owner's request, 2026-08-20; built in session 31): not behind the
              one-time recurring-model notice or the backup choice prompt. */}
          <DueReminder
            renewals={dashboardData.upcomingRenewals}
            blocked={(!financials.recurringModelNoticeSeen && financials.recurring.some((r) => r.confirmCutoverDate)) || (undecided && !!session && serverHasCopy !== null)}
            onConfirm={(id) => handleConfirmRecurringPayment(id)}
            onReview={() => setScreen("recurring")}
            found={loggedFound}
            onLink={handleLinkLoggedEntry}
            onUnlink={handleUnlinkLoggedEntry}
            resetKey={screen}
          />
          {screen === "overview"     && <FinancialDashboard data={dashboardData} financials={financials ?? undefined} onNavigate={setScreen} onKeepRate={(code) => { if (financials) void handleChange(confirmCurrencyRate(financials, code)); }} onConfirmRecurring={handleConfirmRecurringPayment} loggingRecurringIds={loggingRecurringIds} justConfirmedIds={justConfirmedIds} found={loggedFound} onLink={handleLinkLoggedEntry} onUnlink={handleUnlinkLoggedEntry} />}
          {screen === "budget"       && <BudgetScreen financials={financials} dashData={dashboardData} onChange={handleChange} isLatest={(f) => financialsRef.current === f} />}
          {screen === "setup"        && <SetupScreen financials={financials} dashData={dashboardData} onChange={handleChange} />}
          {screen === "finances"     && <InputPanel financials={financials} dashData={dashboardData} onChange={handleChange} session={session} onConfirmRecurring={handleConfirmRecurringPayment} loggingRecurringIds={loggingRecurringIds} justConfirmedIds={justConfirmedIds} onEdit={handleEdit} onPay={setPayingDebtId} onLinkLogged={handleLinkLoggedEntry} onUnlinkLogged={handleUnlinkLoggedEntry} cashEntrySignal={cashEntrySignal} onCashEntryOpened={() => setCashEntrySignal(0)} openGoals={goalsAsked} onGoalsOpened={() => setGoalsAsked(false)} backup={backupState} />}
          {screen === "transactions" && <TransactionsScreen financials={financials} onChange={handleChange} onEdit={(id) => handleEdit("transaction", id)} />}
          {screen === "categories"   && <CategoriesScreen financials={financials} onChange={handleChange} />}
          {screen === "goals"        && <GoalsScreen dashData={dashboardData} financials={financials} onChange={handleChange} onEdit={(id) => handleEdit("goal", id)} onAdd={() => { setGoalsAsked(true); setScreen("finances"); }} />}
          {screen === "debts"        && <DebtsScreen financials={financials} dashData={dashboardData} onEdit={(id) => handleEdit("debt", id)} onPay={setPayingDebtId} />}
          {screen === "recurring"    && <RecurringScreen financials={financials} onEdit={(id) => handleEdit("recurring", id)} renewals={dashboardData.upcomingRenewals} onConfirm={handleConfirmRecurringPayment} found={loggedFound} onLink={handleLinkLoggedEntry} onUnlink={handleUnlinkLoggedEntry} loggingIds={loggingRecurringIds} justConfirmedIds={justConfirmedIds} onChange={handleChange} />}
          {screen === "projections"  && <ProjectionsScreen financials={financials} dashData={dashboardData} onChange={handleChange} />}
          {screen === "journey"      && <JourneyScreen financials={financials} dashData={dashboardData} onNavigate={setScreen} />}
          {screen === "currency"     && <CurrencyScreen financials={financials} onChange={handleChange} />}
          {screen === "trips"        && <TripsScreen financials={financials} onChange={handleChange} />}
          {screen === "balancecheck" && <BalanceCheckScreen financials={financials} dashData={dashboardData} onChange={handleChange} />}
          {screen === "wishlist"     && <WishlistScreen financials={financials} onChange={handleChange} dashData={dashboardData} />}
          {screen === "statistics"   && <StatisticsScreen financials={financials} dashData={dashboardData} />}
          {screen === "report"       && <MonthlyReportScreen financials={financials} />}
          {screen === "daily"        && <DailySpendScreen financials={financials} dashData={dashboardData} onChange={handleChange} />}
          {screen === "afford"       && <AffordScreen financials={financials} dashData={dashboardData} />}
          {screen === "yearly"       && <YearlyCostsScreen financials={financials} onChange={handleChange} />}
          {screen === "lent"         && <LentScreen financials={financials} onChange={handleChange} />}
          {screen === "yearplan"     && <YearPlanScreen financials={financials} dashData={dashboardData} onChange={handleChange} />}
        </div>

      </div>

      {/* Mobile bottom nav */}
      <BottomNav screen={screen} setScreen={setScreen} />

      {/* Merge notice (Phase 2.7 sub-phase 3) -- deliberately NOT auto-dismissed.
          A silent-by-default notification about money changing is what this
          exists to avoid (owner's instruction, 2026-09-01); it stays until
          the user dismisses it themselves. */}
      {/* A11Y-03: on the page before a notice arrives, so it's announced. */}
      <div role="status">
      {mergeNotice && (
        <div
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-4 start-4 end-4 md:start-auto md:end-4 md:max-w-md rounded-2xl px-4 py-3.5 shadow-2xl z-50 flex items-start gap-3"
          style={{ background: T.panel, border: `1px solid ${T.line}` }}
        >
          <span className="text-sm flex-1" style={{ color: T.text }}>
            {said(mergeNotice.text)}
            {mergeNotice.showReviewLink && (
              <>
                {" "}
                <button
                  onClick={() => { setScreen("transactions"); setMergeNotice(null); }}
                  className="underline font-medium"
                  style={{ color: T.brass }}
                >
                  {t("Review in Transactions")}
                </button>
              </>
            )}
          </span>
          <button
            onClick={() => setMergeNotice(null)}
            aria-label={t("Dismiss")}
            className="flex-shrink-0 text-xs px-1.5 py-0.5 rounded-lg transition-opacity"
            style={{ color: T.mute }}
          >
            ✕
          </button>
        </div>
      )}
      </div>

      {/* A change by hand in a closed cycle, said once it's saved. Above the "Deleted" line, which shares the corner; a merge
          notice goes first. On the page before it has words, so it's announced. */}
      <div role="status">
      {closedNotice && !mergeNotice && (
        <div
          className="fixed bottom-[calc(8rem+env(safe-area-inset-bottom))] md:bottom-16 start-4 end-4 md:start-auto md:end-4 md:max-w-md rounded-2xl px-4 py-3 shadow-2xl z-40 flex items-start gap-3"
          style={{ background: T.panel, border: `1px solid ${T.brass}` }}
        >
          <span className="text-sm flex-1" style={{ color: T.text }}>{closedNotice}</span>
          <button onClick={() => setClosedNotice(null)} aria-label={t("Dismiss")} className="flex-shrink-0 text-xs px-1.5 py-0.5 rounded-lg" style={{ color: T.mute }}>✕</button>
        </div>
      )}
      </div>

      {/* A11Y-07 (session 22; approved and merged in session 23, b173718): a change of screen, announced. After the other live regions, so their order holds. */}
      <span id="screen-announcer" role="status" className="sr-only">{screenAnnounced}</span>

      {/* Audit 2.4.153: the backup choice for an undecided account -- blocking, asked once. */}
      {undecided && session && serverHasCopy !== null && (
        <SyncChoicePrompt hasServerCopy={serverHasCopy} encrypts={encryptsBackup} busy={choosingBackup} onChoose={handleBackupChoice} />
      )}
      {confirmingEmail && session && <ConfirmEmailDialog session={session} onConfirmed={emailConfirmed} onClose={() => setConfirmingEmail(false)} />}
      {/* One-time notice: shown once per account migrated onto the confirm-on-due model (Phase 2.5.3) */}
      {!financials.recurringModelNoticeSeen && financials.recurring.some((r) => r.confirmCutoverDate) && (
        <RecurringModelNoticeModal
          outstandingCount={dashboardData.upcomingRenewals.reduce((s, r) => s + r.overdueCount, 0)}
          onDismiss={handleDismissRecurringModelNotice}
        />
      )}

      {/* Shared edit surface -- one sheet per entity kind, opened from
          whichever screen the user was looking at (see EditTarget above). */}
      {editing?.kind === "debt" && (() => {
        const debt = financials.debts.find((d) => d.id === editing.id);
        return debt ? (
          <EditDebtSheet debt={debt} financials={financials} onChange={handleChange} onClose={() => setEditing(null)} />
        ) : null;
      })()}
      {editing?.kind === "recurring" && (() => {
        const rec = financials.recurring.find((r) => r.id === editing.id);
        return rec ? (
          <EditRecurringSheet
            recurring={rec} financials={financials} onChange={handleChange} onClose={() => setEditing(null)}
            onBackfillRecurring={handleBackfillRecurringCycle} backfillingIds={backfillingIds}
          />
        ) : null;
      })()}
      {editing?.kind === "goal" && (() => {
        const goal = financials.goals.find((g) => g.id === editing.id);
        return goal ? (
          <EditGoalSheet goal={goal} financials={financials} onChange={handleChange} onClose={() => setEditing(null)} />
        ) : null;
      })()}
      {/* TODO 145: Other Assets' Edit. Removed on another device while open, it's gone, so the sheet closes. */}
      {editing?.kind === "asset" && (() => {
        const asset = (financials.assets ?? []).find((a) => a.id === editing.id);
        return asset ? (
          <EditAssetSheet asset={asset} financials={financials} onChange={handleChange} onClose={() => setEditing(null)} />
        ) : null;
      })()}
      {payingDebtId && (() => {
        const debt = financials.debts.find((d) => d.id === payingDebtId);
        return debt ? (
          <PayDebtSheet debt={debt} financials={financials} onChange={handleChange} onClose={() => setPayingDebtId(null)} />
        ) : null;
      })()}
      {editing?.kind === "transaction" && (() => {
        const tx = liveEntry(editing.id);
        return tx ? (
          <EditTransactionSheet transaction={tx} financials={financials} onChange={handleChange} onClose={() => setEditing(null)} />
        ) : null;
      })()}
      {paidWithAsk && (
        <PaidWithDialog bill={paidWithAsk.bill.name} about={paidWithAsk.about} cards={financials.cards ?? []}
          onPick={(way) => paidWithAsk.answer(way)} onClose={() => paidWithAsk.answer(null)} />
      )}
      {signOutDialog}
    </div>
  );
}
