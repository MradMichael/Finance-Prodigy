"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getSession, hasValidSession, updateProfile, deleteAccount, signOut, ensureFirstUserIsAdmin, regenerateRecoveryCode, confirmRecoveryCodeSaved, openKeptCopy } from "../../lib/auth";
import RecoveryCodeModal from "../../components/RecoveryCodeModal";
import ChangePassword from "../../components/ChangePassword";
import StrongerKey from "../../components/StrongerKey";
import { useSignOut } from "../../components/useSignOut";
import BackupSwitch from "../../components/BackupSwitch";
import ConfirmEmailDialog from "../../components/ConfirmEmailDialog";
import EmailAddress from "../../components/EmailAddress";
import { EMAIL_CODE } from "../../lib/emailCodeMessages";
import { useEncryptsBackup } from "../../components/useEncryptsBackup";
import ResetDataPanel from "../../components/ResetDataPanel";
import type { Session } from "../../lib/auth";
import { loadData, saveData, deviceBackupChoice, canReadCopy, DATA_UNREADABLE, keepUnreadableRecord, removeUnreadableCopies, hasUnreadableCopies, activeTransactions, syncAllowed, resetFinancials, saveFailureKind, SAVE_FAILURE_REASON, listKeptCopies, removeKeptCopy, fmtDate, isoLocalDay } from "../../lib/localData";
import { computeDashboard } from "../../lib/computeDashboard";
import { buildReportHtml } from "../../lib/printReport";
import { pushToServer, pullFromServer, getLastSyncTime, confirmOverwriteIfNeeded, mergeAndPush, recordMergeStored, recordRestoreStored, buildMergeNoticeText, applyBackupChoice, NEWER_BACKUP_MESSAGE, OUTDATED_BUILD_MESSAGE, mergeCopyIntoLocal, FIRST_PUSH_BASE, type BackupChoice } from "../../lib/syncService";
import { PUSH_NOT_RECORDED, RESTORE_NOT_RECORDED_NOTICE } from "../../lib/storageNotices";
import { saveSeen, loadSeen } from "../../lib/syncSeen";
import { takeUnseenClashes } from "../../lib/clashNotice";
import { restoreFromExport, withDeviceBackupChoice } from "../../lib/syncMerge";
import { restoreFileEverywhere } from "../../lib/restoreFile";
import { forgetSyncBase } from "../../lib/syncBase";
import { REGENERATE } from "../../lib/recoveryMessages";
import { BACKUP_DAMAGED_STOP } from "../../lib/damagedBackup";
import { backupOffDeleteFailed } from "../../lib/backupOffMessages";
import type { LocalFinancials } from "../../lib/localData";
import { LOAD_FAILED, KEPT_COPY_NOT_READ, DOWNLOAD_ORIGINAL, DOWNLOAD_ORIGINAL_NOTE, loadFailure, type LoadFailure } from "../../lib/loadFailure";
import { isAnalyticsOptedIn, setAnalyticsOptIn } from "../../lib/analytics";
import { useTheme, useThemeControl } from "../../contexts/ThemeContext";
import DeviceUnlockSetting from "../../components/DeviceUnlockSetting";
import PhoneRemindersSetting from "../../components/PhoneRemindersSetting";
import LanguageChoice from "../../components/LanguageChoice";
import StorageKeep from "../../components/StorageKeep";
import VersionCheck from "../../components/VersionCheck";
import { THEMES, type ThemeKey } from "../../lib/theme";
import Field from "../../components/form/Field";
import { DateFieldDMY } from "../../components/form/Primitives";
import { downloadDataFile, downloadOriginal } from "../../lib/exportData";
import { isAppBuild } from "../../lib/appTarget";
import { syncStopText } from "../../lib/appUpdate";
import { backward, later, onward, said, t, tn } from "../../lib/words";
import { dayAndTime } from "../../lib/figures";
import { tx } from "../../components/words";

// Each theme's own accent and panel, from lib/theme.ts (they were copied here by hand, and drift when
// a theme changes: A11Y-01, session 22).
const THEME_SWATCHES: { key: ThemeKey; accent: string; bg: string }[] = (["ledger", "midnight", "obsidian", "aurora", "ember", "ivory"] as ThemeKey[])
  .map((key) => ({ key, accent: THEMES[key].jade, bg: THEMES[key].panel }));

/** App plan item 7: in the phone app the sync stops say to update ESSA from Google Play (a reload can't update it). */
const newerText = () => syncStopText("newer", NEWER_BACKUP_MESSAGE);
const outdatedText = () => syncStopText("outdated", OUTDATED_BUILD_MESSAGE);

/** App plan item 6: the phone app's share sheet didn't open (lib/phoneShare.ts). */
const SHARE_FAILED = later("The phone couldn't open the share sheet. Try again.");

/** TODO 153 (owner, 2026-12-09, F2): while backup is off, nothing uploads from this device, Merge included. */
const MERGE_OFF = later("Merge is off while backup is off. Turn backup on to merge with your backup.");
/** TODO 153 (D2): Merge with no backup uploads this device's copy, and says so. */
const MERGED_NO_BACKUP = later("✓ There was no backup on the server, so this device's copy is now your backup.");
/** TODO 153 (D2): Restore with no backup. (It said the pull's text, which ended by telling people to push.) */
const NOTHING_TO_RESTORE = later("✗ There's no backup on the server yet, so there's nothing to restore.");

/** The word that confirms it, in the picked language or in English. */
const typedDelete = (typed: string) => [t("delete"), "delete"].includes(typed.toLowerCase());

/** An instant's local time, HH:MM. */
const localTime = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

export default function ProfilePage() {
  const router  = useRouter();
  const T       = useTheme();
  const { theme: activeTheme, setTheme } = useThemeControl();

  const [session,       setSession]       = useState<Session | null>(null);
  const [name,          setName]          = useState("");
  const [saveMsg,       setSaveMsg]       = useState("");
  const [showDelete,    setShowDelete]    = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [syncMsg,       setSyncMsg]       = useState("");
  const [syncing,       setSyncing]       = useState(false);
  const [emailJustConfirmed, setEmailJustConfirmed] = useState(false); // in the backup's box: the address above says so too
  const [confirmingEmail, setConfirmingEmail] = useState(false); // docs/plans/email-code.md: before a new backup starts
  const [pdfDetailed,   setPdfDetailed]   = useState(false);
  const [advancedOpen,  setAdvancedOpen]  = useState(false);
  const [pdfDateFrom,   setPdfDateFrom]   = useState("");
  const [pdfDateTo,     setPdfDateTo]     = useState("");
  const [downloading,   setDownloading]   = useState<"data" | "pdf" | null>(null);
  const [downloadMsg,   setDownloadMsg]   = useState("");
  const [importing,     setImporting]     = useState(false);
  const [importMsg,     setImportMsg]     = useState("");
  const [newRecoveryCode, setNewRecoveryCode] = useState<string | null>(null);
  const [newRecoveryNote, setNewRecoveryNote] = useState<string | undefined>(undefined);
  const [recoveryMsg,     setRecoveryMsg]     = useState("");
  const [regenerating,    setRegenerating]    = useState(false);
  const [lastSync,      setLastSync]      = useState<string | null>(null);
  const [analyticsOn,   setAnalyticsOn]   = useState(false);
  // Audit 2.4.153: null until loaded, so the switch never flashes a wrong state.
  const [backupOn,      setBackupOn]      = useState<boolean | null>(null);
  // A new recovery code, a choice or a sync can change it.
  const encryptsBackup = useEncryptsBackup(session?.email, `${newRecoveryCode ?? ""}|${syncing}`);
  // Session 23, item 4 (owner): the data saved in this browser couldn't be opened (ERR-04's case).
  const [unreadable,    setUnreadable]    = useState<LoadFailure | null>(null);
  // The message at the top says the backup can be restored, so the section that holds that button is open.
  useEffect(() => { if (unreadable) setAdvancedOpen(true); }, [unreadable]);
  const [originalMsg,   setOriginalMsg]   = useState("");
  const [resetCounts,   setResetCounts]   = useState<{ transactions: number; goals: number; debts: number; recurring: number } | null>(null);
  const [resetMsg,      setResetMsg]      = useState("");
  // Session 28, item 3 (owner; wording approved, merged in session 29): kept copies, each opened with the password it was locked with.
  const [keptCopies,    setKeptCopies]    = useState<{ key: string; keptAt: string }[]>([]);
  const [copyPasswords, setCopyPasswords] = useState<Record<string, string>>({});
  const [copyMsgs,      setCopyMsgs]      = useState<Record<string, string>>({});
  useEffect(() => { const s = getSession(); if (s) setKeptCopies(listKeptCopies(s.userId)); }, []);

  // A restore, merge or opened copy reloads to the dashboard a moment later (see handlePull).
  // The pending reloads are cleared if this page goes first (session 30: one fired after a
  // test had ended); the dashboard reads the stored data on its own mount either way.
  const reloadTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const reloadSoon = (ms: number) => { reloadTimers.current.push(setTimeout(() => { window.location.href = "/"; }, ms)); };
  useEffect(() => () => { reloadTimers.current.forEach(clearTimeout); }, []);

  useEffect(() => {
    ensureFirstUserIsAdmin();
    const s = getSession();
    if (!s || !hasValidSession()) {
      // Same session-outlives-its-key gap as the main dashboard — this page
      // also calls loadData/saveData (export, pull), so it needs the same guard.
      if (s) signOut();
      router.replace("/sign-in");
      return;
    }
    setSession(s);
    setName(s.name);
    setLastSync(getLastSyncTime());
    setAnalyticsOn(isAnalyticsOptedIn());
    loadData(s.userId).then((d) => {
      setBackupOn(syncAllowed(d));
      setResetCounts(countsOf(d));
    }).catch((err: unknown) => setUnreadable(loadFailure(err))); // item 4: said at the top; the page stays usable
  // Mount-only, deliberately NOT keyed on `router` (session 15; the dashboard's
  // reasoning, app/page.tsx's load effect). `router` is used only to redirect
  // when there's no session, which ends the effect at once. Keyed on it, the
  // effect re-ran whenever useRouter() returned a new object: a loadData per
  // render, its setState causing the next render. next/navigation's router is
  // stable, but test mocks weren't, and a load still in flight when a test
  // file's environment was torn down threw an unhandled "window is not
  // defined" (CI's client UTC leg, session 15). page.load-effect-deps.test.tsx
  // mocks useRouter hostilely and fails if the dependency comes back.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** What "Reset all data" is about to erase, named in its confirm. */
  function countsOf(d: LocalFinancials) {
    return { transactions: activeTransactions(d.transactions).length, goals: d.goals.length, debts: d.debts.length, recurring: (d.recurring ?? []).length };
  }

  /**
   * "Reset all data" (moved here from My Finances). Keeps the account and the
   * backup choice. With backup on it uploads the empty copy now -- the
   * confirm said so -- rather than leaving the server copy to be replaced by
   * a later auto-sync the owner cannot see from this page.
   */
  /** This device's data, or null when it can't be opened (item 4); the caller says so in ERR-04's words. */
  async function readLocal(userId: string): Promise<LocalFinancials | null> {
    try { return await loadData(userId); } catch (err) { setUnreadable(loadFailure(err)); return null; }
  }

  async function handleResetData() {
    if (!session) return;
    const current = await readLocal(session.userId);
    if (!current) { setResetMsg("✗ " + said(LOAD_FAILED)); return; }
    const next = resetFinancials(current);
    try {
      await saveData(next, session.userId);
    } catch (err) {
      setResetMsg(`✗ ${t("Couldn't erase your data on this device.")} ${SAVE_FAILURE_REASON[saveFailureKind(err)]} ${t("Nothing was changed.")}`);
      return;
    }
    // Session 24, item 1 (owner): and any copy kept of a record that couldn't be opened. Only once the
    // empty record is saved, so a failed erase still changes nothing.
    removeUnreadableCopies(session.userId);
    setResetCounts(countsOf(next));
    if (syncAllowed(next)) {
      const r = await pushToServer(session.email, next, { allowEmptyOverwrite: true });
      setResetMsg(r.ok ? t("✓ All data erased, here and in your server backup.") : t("All data erased on this device, but updating the server backup failed: {reason}", { reason: said(r.error ?? "") }));
    } else {
      setResetMsg(t("✓ All data erased on this device."));
    }
  }

  /** Audit 2.4.153: record the backup choice and perform its one consequence. */
  async function chooseBackup(choice: BackupChoice, askedAlready = false) {
    if (!session) return;
    setSyncing(true); setSyncMsg("");
    const current = await readLocal(session.userId);
    if (!current) { setSyncing(false); setSyncMsg("✗ " + said(LOAD_FAILED)); return; }
    const { data: next, result } = await applyBackupChoice(session.email, current, choice);
    try {
      await saveData(next, session.userId);
    } catch (err) {
      // The server half has already happened by now, so say what it did.
      const serverSide = choice === "on" && result?.ok ? ` ${t("A copy did reach the server.")}`
        : choice === "off-delete" && result?.ok ? ` ${t("The server copy was deleted.")}` : "";
      setSyncing(false);
      setSyncMsg(`✗ ${t("Couldn't save your backup choice on this device.")} ${SAVE_FAILURE_REASON[saveFailureKind(err)]}${serverSide}`);
      return;
    }
    setBackupOn(choice === "on");
    setSyncing(false);
    if (choice === "on") {
      if (result?.ok) { setLastSync(result.syncedAt ?? null); setSyncMsg(t("✓ Backup is on. Your data has been copied to the server.")); }
      else if (result?.declined) setSyncMsg(result.error ?? "");
      // TODO 154: a floor's refusal is a stop, said in its own words, not "the first upload failed: unknown error".
      else if (result?.newerVersion) setSyncMsg(newerText());
      else if (result?.outdatedBuild) setSyncMsg(outdatedText());
      else if (result?.unreadable) setSyncMsg(BACKUP_DAMAGED_STOP);
      else if (result?.emailNotConfirmed) { setSyncMsg(EMAIL_CODE.backupWaits); setConfirmingEmail(!askedAlready); }
      else setSyncMsg(t("Backup is on, but the first upload failed: {reason} It will retry after your next change.", { reason: result?.error ? said(result.error) : t("unknown error") }));
    } else if (choice === "off-delete") {
      setSyncMsg(result?.ok
        ? t("✓ Backup is off and the server copy has been deleted.")
        : backupOffDeleteFailed(result)); // session 23, item 6; approved by the owner and merged in session 24 (070f457)
    } else {
      setSyncMsg(t("✓ Backup is off. The copy already on the server was kept and will no longer update."));
    }
  }

  function toggleAnalytics() {
    const next = !analyticsOn;
    setAnalyticsOptIn(next);
    setAnalyticsOn(next);
  }

  async function handlePull() {
    if (!session) return;
    // 2.4.37: this device may hold real data the server's copy would
    // silently replace -- ask first if so, rather than the previous
    // unconditional overwrite.
    if (!(await confirmOverwriteIfNeeded(session.userId, t("what's on the server")))) return;
    setSyncing(true); setSyncMsg("");
    // Session 10 (DI-15 on pulls): the time is recorded once the copy is stored (recordRestoreStored).
    const result = await pullFromServer(session.email);
    if (result.ok) {
      // Item 3b (session 25): the server's copy replaces this device's data, not its backup choice.
      const current = await loadData(session.userId).catch(() => null) ?? await deviceBackupChoice(session.userId);
      try {
        await keepUnreadableRecord(session.userId); // item 4 (owner): an unreadable record is kept, not overwritten
        await saveData(withDeviceBackupChoice(result.data, current), session.userId);
      } catch (err) {
        setSyncing(false);
        setSyncMsg(`✗ ${t("Couldn't save the server's copy on this device.")} ${SAVE_FAILURE_REASON[saveFailureKind(err)]} ${t("Nothing was changed.")}`);
        return;
      }
      const notRecorded = !recordRestoreStored(session.userId, result.syncedAt);
      const firstSync = !(await loadSeen(session.userId));
      await saveSeen(session.userId, result.data); // plan H 5b: stored, so recorded
      // Session 7: with no record before, the restored copy's clash records are taken as shown.
      if (firstSync) await takeUnseenClashes(session.userId, result.data, undefined, { firstSync: true });
      setLastSync(result.syncedAt);
      // Session 9: restored, but this device couldn't note when (storage); said, and given time to be read (owner's sentence, session 10).
      setSyncMsg(notRecorded ? RESTORE_NOT_RECORDED_NOTICE : t("✓ Data restored from database. Reloading…"));
      // The dashboard (app/page.tsx) only reads localStorage once, into React
      // state, on its own mount -- it has no way to know data changed here on
      // a different route. Without a hard reload, the dashboard keeps showing
      // (and editing on top of) its stale pre-pull state, and the very next
      // edit there would silently overwrite the just-restored data with a
      // merge based on that stale state. A full navigation forces it to
      // remount and re-read the localStorage this just wrote.
      reloadSoon(notRecorded ? 3000 : 700);
    } else {
      setSyncing(false);
      setSyncMsg(result.notFound ? NOTHING_TO_RESTORE : "✗ " + said(result.error));
    }
  }

  /**
   * TODO 153 (owner, 2026-12-09, D2): Merge found no backup to merge with, so this device's copy becomes it. Based on
   * 1970, so a copy another device made meanwhile is refused (the stale sentence, pointing to Merge), not replaced.
   * Nothing on this device changes, so there's no reload.
   */
  async function uploadAsBackup(email: string, local: LocalFinancials) {
    const r = await pushToServer(email, local, { baseSyncedAt: FIRST_PUSH_BASE });
    setSyncing(false);
    if (r.ok) {
      setLastSync(r.syncedAt ?? null);
      setSyncMsg(r.notRecorded ? `${said(MERGED_NO_BACKUP)} ${said(PUSH_NOT_RECORDED)}` : MERGED_NO_BACKUP);
      return;
    }
    if (r.emailNotConfirmed) { setSyncMsg(EMAIL_CODE.backupWaits); setConfirmingEmail(true); return; }
    setSyncMsg(r.newerVersion ? newerText() : r.outdatedBuild ? outdatedText() : "✗ " + said(r.error ?? ""));
  }

  // Phase 2.7 sub-phase 3 -- the primary action for a known conflict:
  // merge instead of choosing a side. Restore stays below, to discard this
  // device's side (design note, docs/ROADMAP.md Phase 2.7). Push, which
  // discarded the server's, is gone (TODO 153, D1): the backup switch is the
  // last resort, said under the button.
  async function handleMerge() {
    if (!session) return;
    setSyncing(true); setSyncMsg("");
    const local = await readLocal(session.userId);
    if (!local) { setSyncing(false); setSyncMsg("✗ " + said(LOAD_FAILED)); return; }
    // F2: this device's choice as stored now (another tab may have turned backup off since this page read it).
    if (!syncAllowed(local)) { setSyncing(false); setBackupOn(false); setSyncMsg(MERGE_OFF); return; }
    const result = await mergeAndPush(session.email, local);
    if (!result.ok && "notFound" in result && result.notFound) { await uploadAsBackup(session.email, local); return; } // D2
    if (!result.ok) {
      setSyncing(false);
      // Travel slice 0: a backup from newer code; nothing merged (the owner's message, session 15).
      setSyncMsg(result.newerVersion ? newerText() : result.outdatedBuild ? outdatedText() : "✗ " + said(result.error));
      return;
    }
    try {
      await saveData(result.mergedData, session.userId);
    } catch (err) {
      // DI-15: not held here, so nothing is recorded; the previous record stays (owner, session 8).
      setSyncing(false);
      setSyncMsg(`✗ ${t("The merge reached the server, but couldn't be saved on this device.")} ${SAVE_FAILURE_REASON[saveFailureKind(err)]}`);
      return;
    }
    await recordMergeStored(session.userId, result); // DI-15: stored, so now the sync is recorded
    setLastSync(result.syncedAt);
    // Plan H 5d: changes both devices made that this device hasn't shown; on a first merge, what may differ.
    const named = await takeUnseenClashes(session.userId, result.mergedData, undefined, { firstSync: result.firstSync });
    const notice = buildMergeNoticeText(result.addedFromServer, result.conflictDetails, named, result.replacedCloses, result.nonTransactionDivergence ?? [], result.closedEdits ?? [], result.resetElsewhere);
    setSyncMsg(`${t("✓ Merged.")} ${notice.text || t("Nothing new from your other device.")}`);
    // Same reload requirement as handlePull -- the dashboard only reads
    // localStorage once, on its own mount.
    reloadSoon(900);
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!session || !name.trim()) return;
    updateProfile(session.userId, name.trim());
    const updated = { ...session, name: name.trim() };
    setSession(updated);
    setSaveMsg(t("Saved!"));
    setTimeout(() => setSaveMsg(""), 2000);
  }

  async function handleDelete() {
    if (!session) return;
    if (!typedDelete(deleteConfirm)) return;
    const { serverCleanupOk, everSynced } = await deleteAccount(session.userId);
    // 2.2.18: local deletion has already happened by this point regardless
    // -- this only decides whether to also warn about the server half, not
    // whether to proceed. alert() (not a styled inline message) because
    // this page navigates away immediately after; a message left in
    // component state would never be seen once unmounted, and this file
    // already uses the same native-dialog pattern elsewhere.
    // Owner's pick (18 Dec 2026): nothing for an account this device never synced, which has no server copy from it.
    if (!serverCleanupOk && everSynced) {
      alert(t("Your local data has been deleted. We couldn't confirm your server backup was also removed. This doesn't affect your device, but a copy may still exist on the server."));
    }
    router.push("/sign-in");
  }

  // "You can leave anytime, nothing's locked in" is a real trust signal for
  // a financial app asking strangers for their data — and cheap to build,
  // since LocalFinancials is already a single serializable object.
  async function handleExport() {
    if (!session) return;
    setDownloading("data"); setDownloadMsg("");
    try {
      const data = await readLocal(session.userId);
      if (!data) { setDownloadMsg("✗ " + said(LOAD_FAILED)); return; }
      // D3: the same file the Overview's export reminder downloads, through one function (deleted
      // transactions left out), which also records the time for the reminder. App plan item 6: in the phone app
      // it opens the share sheet, and this waits for it to close.
      if ((await downloadDataFile(data, session.userId)) === "failed") setDownloadMsg("✗ " + said(SHARE_FAILED));
    } finally {
      setDownloading(null);
    }
  }

  /** docs/plans/unreadable-data.md: the saved data as it is, when ESSA can't read it. */
  async function handleDownloadOriginal() {
    if (!session) return;
    setOriginalMsg("");
    if ((await downloadOriginal(session.userId)) === "failed") setOriginalMsg("✗ " + said(isAppBuild() ? SHARE_FAILED : LOAD_FAILED));
  }

  // The counterpart to handleExport — restoring one of those downloaded
  // files back into the account. Added per owner's explicit request (2.4.37):
  // before this, an export was read-only for anyone but a developer with
  // filesystem access — the data existed but there was no way in the app
  // itself to put it back, which is exactly the gap the owner hit recovering
  // from 2.4.33 by hand. Same destination as Pull (saveData, full reload),
  // same guard (confirmOverwriteIfNeeded) — the only thing that changes is
  // where the replacement data comes from.
  // Session 28, item 3 (owner; wording approved, merged in session 29): open a kept copy, merge it as a fetched copy is
  // merged, save, and only then remove the copy. A wrong password or a failed save changes nothing.
  async function handleOpenCopy(key: string) {
    if (!session) return;
    const say = (text: string) => setCopyMsgs((m) => ({ ...m, [key]: text }));
    say("");
    const plain = await openKeptCopy(session.userId, key, copyPasswords[key] ?? "");
    if (plain === null) { say(t("That password doesn't open this copy.")); return; }
    let copy: LocalFinancials | null = null;
    try { copy = JSON.parse(plain) as LocalFinancials; } catch { copy = null; }
    if (!canReadCopy(copy) || !copy) { say(KEPT_COPY_NOT_READ); return; }
    const local = await readLocal(session.userId);
    if (!local) { say("✗ " + said(LOAD_FAILED)); return; }
    const merged = await mergeCopyIntoLocal(local, copy);
    if (merged.newerVersion) { say(newerText()); return; }
    try {
      await saveData(merged.mergedData, session.userId);
    } catch (err) {
      say(`${t("Couldn't save the merged data on this device.")} ${SAVE_FAILURE_REASON[saveFailureKind(err)]} ${t("The copy is still kept.")}`);
      return;
    }
    removeKeptCopy(key);
    const named = await takeUnseenClashes(session.userId, merged.mergedData, undefined, { firstSync: merged.firstSync });
    const notice = buildMergeNoticeText(merged.addedFromServer, merged.conflictDetails, named, merged.replacedCloses, merged.nonTransactionDivergence, merged.closedEdits, merged.resetElsewhere);
    say(`${t("✓ The copy was merged into your data.")} ${notice.text || t("It held nothing this device didn't already have.")} ${t("Reloading…")}`);
    // Same reload requirement as handlePull: the dashboard reads the stored data once, on its own mount.
    reloadSoon(1500);
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // clears the input so re-selecting the same file later still fires onChange
    if (!file || !session) return;
    setImportMsg("");

    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      setImportMsg(t("✗ That file isn't valid JSON."));
      return;
    }
    // Deliberately loose — this only needs to catch "wrong file entirely"
    // (a PDF renamed .json, a bank statement CSV saved as .json, an empty
    // file), not validate the full schema. migrateFinancials (via saveData)
    // already handles real schema differences between export vintages; a
    // strict validator here would just be a second, competing definition of
    // "valid," another duplicate-logic site this project has been bitten by
    // before.
    if (
      typeof parsed !== "object" || parsed === null ||
      !Array.isArray((parsed as Record<string, unknown>).transactions) ||
      typeof (parsed as Record<string, unknown>).schemaVersion !== "number"
    ) {
      setImportMsg(t("✗ That doesn't look like an ESSA export file."));
      return;
    }

    // docs/plans/import-replaces-backup.md: with backup on, the file replaces the backup too, and asks in its own words.
    const here = await loadData(session.userId).catch(() => null);
    const choice = here ?? await deviceBackupChoice(session.userId);
    if (choice && syncAllowed(choice)) { await importWithBackup(parsed as LocalFinancials, here, choice); return; }

    if (!(await confirmOverwriteIfNeeded(session.userId, t("the file you selected"), parsed))) return;

    setImporting(true);
    try {
      // DI-13 follow-up (session 3): through restoreFromExport, so a restore
      // after a reset wins on every device -- the file's keys are revived,
      // and the reset's records still hold for everything the file lacks.
      // Nothing stored here, or unreadable: the file as is, as before.
      const current = await loadData(session.userId).catch(() => null);
      // Item 3b (session 25): this device's backup choice stays as it is, also when the rest of its record can't be read.
      const restored = current ? restoreFromExport(current, parsed as LocalFinancials) : withDeviceBackupChoice(parsed as LocalFinancials, await deviceBackupChoice(session.userId));
      if (!canReadCopy(restored)) throw new Error(DATA_UNREADABLE); // as the save would, before anything is kept
      if (!current) await keepUnreadableRecord(session.userId); // item 4 (owner): an unreadable record is kept, not overwritten
      await saveData(restored, session.userId);
      forgetSyncBase(session.userId);
      setImportMsg(t("✓ Data restored from file. Reloading…"));
      // Same reload requirement as handlePull — see its own comment.
      reloadSoon(700);
    } catch (err) {
      setImportMsg(importFailed(err));
      setImporting(false);
    }
  }

  async function importWithBackup(file: LocalFinancials, current: LocalFinancials | null, choice: Pick<LocalFinancials, "syncChoice">) {
    if (!session) return;
    setImporting(true);
    try {
      const r = await restoreFileEverywhere({ userId: session.userId, email: session.email, current, choice, file, ask: (question) => confirm(question) });
      if (r.kind === "restored") {
        if (r.syncedAt) setLastSync(r.syncedAt);
        setImportMsg(r.notYet === undefined
          ? t("✓ Data restored from file, on this device and in your backup. Reloading…")
          : t("✓ Data restored from file on this device. Your backup hasn't been replaced yet: {reason} ESSA tries again when it opens. Reloading…", { reason: r.notYet }));
        reloadSoon(r.notYet === undefined ? 700 : 4000);
        return;
      }
      if (r.kind === "refused") setImportMsg("✗ " + r.text);
    } catch (err) {
      setImportMsg(importFailed(err));
    }
    setImporting(false);
  }

  // Name the cause. "Couldn't restore that file" blamed the file even when
  // the file was fine and this browser couldn't hold that much (DI-07, and
  // a genuinely full store). Only an unrecognised failure, most likely the
  // file's own content, still points at the file.
  function importFailed(err: unknown): string {
    const kind = saveFailureKind(err);
    return kind === "full" ? t("✗ That file is too large to store in this browser. Nothing was changed.")
      : kind === "unknown" ? t("✗ Couldn't restore that file. Nothing was changed.")
      : `✗ ${t("Couldn't restore the file on this device.")} ${SAVE_FAILURE_REASON[kind]} ${t("Nothing was changed.")}`;
  }

  // "Download as PDF" is just printing a report to the browser's own Save
  // as PDF destination — no PDF-generation library needed. Opens in a new
  // tab (rather than printing the profile page itself) so the report gets
  // its own clean, print-optimized layout instead of fighting the app's
  // dark theme and navigation chrome.
  async function handleDownloadPdf() {
    if (!session) return;
    setDownloadMsg("");
    // Opened synchronously, before any await, so browsers still treat it as
    // a direct response to the click rather than a popup to block — once an
    // await separates window.open() from the click event, most browsers no
    // longer consider it user-initiated.
    const win = window.open("", "_blank");
    if (!win) {
      // popup blocked — this used to fail with zero feedback, leaving the
      // user thinking the button just didn't work.
      setDownloadMsg(t("✗ Your browser blocked the report from opening. Allow popups for this site and try again."));
      return;
    }
    setDownloading("pdf");
    try {
      const data = await readLocal(session.userId);
      if (!data) { win.close(); setDownloadMsg("✗ " + said(LOAD_FAILED)); return; }
      const dash = computeDashboard(data);
      const html = buildReportHtml(session.name, data, dash, {
        detailed: pdfDetailed,
        dateFrom: pdfDetailed && pdfDateFrom ? pdfDateFrom : undefined,
        dateTo: pdfDetailed && pdfDateTo ? pdfDateTo : undefined,
      });
      win.document.write(html);
      win.document.close();
      win.onload = () => win.print();
    } finally {
      setDownloading(null);
    }
  }

  /**
   * FB-1b2 (SEC-09): regenerate does the server's half itself -- through
   * /relink, before anything is kept -- and refuses rather than return a code
   * the server doesn't know. So a refusal shows its reason and no code, and
   * nothing is pushed afterwards. (The push that used to follow never
   * reached the server's recovery hash: a push keeps the registered one.)
   */
  async function handleRegenerateRecovery() {
    if (!session) return;
    setRecoveryMsg("");
    if (!confirm(REGENERATE.confirm)) return;
    setRegenerating(true);
    try {
      const result = await regenerateRecoveryCode(session.userId);
      if (!result.ok) { setRecoveryMsg(result.error); return; }
      setNewRecoveryNote(result.note);
      setNewRecoveryCode(result.recoveryCode);
    } finally {
      setRegenerating(false);
    }
  }

  // TODO 142 (plan B): the same sign-out as Home's. Home's pending upload can't be seen from here, so it's the record of
  // the last backup that says whether there's something to upload.
  const { signOut: askToSignOut, dialog: signOutDialog } = useSignOut({ session, copy: () => (session ? readLocal(session.userId) : null) });

  const initials = session ? session.name.split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2) : "…";

  return (
    <div className="min-h-screen" style={{ background: T.ink }}>

      {/* Top bar */}
      <header
        className="flex items-center gap-3 px-6 py-3"
        style={{ background: T.panel, borderBottom: `1px solid ${T.line}` }}
      >
        <button
          onClick={() => router.push("/")}
          className="text-sm px-3 py-1.5 rounded-lg transition-opacity"
          style={{ color: T.mute }}
        >
          {backward()} {t("Back")}
        </button>
        <span className="text-sm font-medium" style={{ color: T.text }}>{t("Account settings")}</span>
      </header>

      <div className="max-w-lg mx-auto px-4 py-10 space-y-6">

        {/* Session 23, item 4 (owner): ERR-04's approved words, here too. */}
        {unreadable && (
          <div role="alert" className="rounded-2xl px-5 py-4" style={{ background: T.panel, border: `1px solid ${T.coral}` }}>
            <p className="text-sm" style={{ color: T.text }}>{said(unreadable.title)}</p>
            <p className="text-xs mt-1" style={{ color: T.mute }}>{said(unreadable.next)}</p>
            {unreadable.original && (
              <>
                <button
                  onClick={handleDownloadOriginal}
                  className="mt-3 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all hover:opacity-90"
                  style={{ background: T.line, color: T.text }}
                >
                  {said(DOWNLOAD_ORIGINAL)}
                </button>
                <p className="text-xs mt-2" style={{ color: T.mute }}>{said(DOWNLOAD_ORIGINAL_NOTE)}</p>
                {originalMsg && <p className="text-xs mt-1" style={{ color: T.coral }}>{originalMsg}</p>}
              </>
            )}
          </div>
        )}

        {/* Avatar */}
        <div className="flex flex-col items-center gap-3 py-6">
          <div
            className="w-20 h-20 rounded-full flex items-center justify-center text-2xl font-bold shadow-lg"
            style={{ background: T.jade + "25", color: T.jade, border: `2px solid ${T.jade}40` }}
          >
            {initials}
          </div>
          {session && (
            <p className="text-sm" style={{ color: T.mute }}>{session.email}</p>
          )}
        </div>

        {/* Appearance */}
        <div
          className="rounded-2xl p-6 space-y-4"
          style={{ background: T.panel, border: `1px solid ${T.line}` }}
        >
          <h2 className="text-sm font-semibold" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>
            {t("Appearance")}
          </h2>
          <p className="text-xs" style={{ color: T.mute }}>{t("Choose your color palette")}</p>
          <div className="grid grid-cols-3 gap-3">
            {THEME_SWATCHES.map(({ key, accent, bg }) => {
              const meta = THEMES[key];
              const active = activeTheme === key;
              return (
                <button
                  key={key}
                  onClick={() => setTheme(key)}
                  className="rounded-2xl p-4 text-start transition-all hover:opacity-90 active:scale-95"
                  style={{
                    background: bg,
                    border: `2px solid ${active ? accent : "transparent"}`,
                    boxShadow: active ? `0 0 0 1px ${accent}40` : "none",
                  }}
                >
                  <div className="flex gap-1.5 mb-3">
                    <div className="w-3 h-3 rounded-full" style={{ background: accent }} />
                    <div className="w-3 h-3 rounded-full opacity-60" style={{ background: accent }} />
                    <div className="w-3 h-3 rounded-full opacity-30" style={{ background: accent }} />
                  </div>
                  <p className="text-xs font-semibold" style={{ color: accent }}>{meta.name}</p>
                  <p className="text-[10px] mt-0.5" style={{ color: accent }}>{meta.desc}</p>
                </button>
              );
            })}
          </div>
        </div>

        <LanguageChoice />

        {/* Edit name */}
        <div
          className="rounded-2xl p-6 space-y-4"
          style={{ background: T.panel, border: `1px solid ${T.line}` }}
        >
          <h2 className="text-sm font-semibold" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>
            {t("Profile")}
          </h2>
          <form onSubmit={handleSave} className="space-y-4">
            <Field label={t("Display name")} value={name} onChange={setName} placeholder={t("Your name")} />
            <button
              type="submit"
              disabled={!name.trim()}
              className="px-5 py-2.5 rounded-xl text-sm font-semibold transition-all hover:opacity-90 active:scale-95 disabled:opacity-40 disabled:pointer-events-none"
              style={{ background: T.jade, color: T.ink }}
            >
              {t("Save changes")}
            </button>
            <span role="status">{saveMsg && (
              <span className="text-xs ms-3" style={{ color: T.jade }}>{saveMsg}</span>
            )}</span>
          </form>
          {/* With backup off nothing depends on it, and Profile asks the server nothing. A backup that was waiting starts now. */}
          {session && backupOn && <EmailAddress key={String(emailJustConfirmed)} session={session} waiting={!lastSync} onConfirmed={() => { if (backupOn && !lastSync) void chooseBackup("on", true); }} />}
        </div>

        {session && <ChangePassword userId={session.userId} />}
        {session && (
          <StrongerKey userId={session.userId} codeOnScreen={newRecoveryCode !== null}
            onCode={(code, note) => { setNewRecoveryNote(note); setNewRecoveryCode(code); }} />
        )}

        {/* Account recovery */}
        <div
          className="rounded-2xl p-6 space-y-3"
          style={{ background: T.panel, border: `1px solid ${T.line}` }}
        >
          <h2 className="text-sm font-semibold" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>
            {t("Account recovery")}
          </h2>
          <p className="text-xs" style={{ color: T.mute }}>
            {t("Your recovery code is shown once and never stored, so it can't be displayed again. Lost it? Generate a new one now, while you know you're safely signed in. Once the new code is accepted, your old one stops working.")}
          </p>
          <button
            onClick={handleRegenerateRecovery}
            disabled={regenerating}
            className="px-5 py-2.5 rounded-xl text-sm font-semibold transition-all hover:opacity-90 disabled:opacity-40 disabled:pointer-events-none"
            style={{ background: T.line, color: T.text }}
          >
            {regenerating ? t("Generating…") : t("Generate new recovery code")}
          </button>
          <div role="status">{recoveryMsg && <p className="text-xs" style={{ color: T.coral }}>{recoveryMsg}</p>}</div>
        </div>

        {/* App plan item 3: the phone app's fingerprint unlock (renders nothing on the website). */}
        {session && <DeviceUnlockSetting userId={session.userId} />}
        {/* App plan item 4: reminders on the phone (renders nothing on the website). */}
        {session && <PhoneRemindersSetting userId={session.userId} />}

        {/* Sign out */}
        <div
          className="rounded-2xl p-6"
          style={{ background: T.panel, border: `1px solid ${T.line}` }}
        >
          <h2 className="text-sm font-semibold mb-4" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>
            {t("Session")}
          </h2>
          <button
            onClick={askToSignOut}
            className="px-5 py-2.5 rounded-xl text-sm font-semibold transition-all hover:opacity-90"
            style={{ background: T.line, color: T.text }}
          >
            {t("Sign out")}
          </button>
        </div>

        {/* Database sync */}
        <div
          className="rounded-2xl p-6 space-y-4"
          style={{ background: T.panel, border: `1px solid ${T.line}` }}
        >
          <div>
            <h2 className="text-sm font-semibold" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>
              {t("Database sync")}
            </h2>
            {/* Audit 2.4.153: the choice. Replaces two sentences that were or
                would become false -- "most changes sync automatically" (only
                with backup on) and "disable sync by not pushing" (never true:
                every edit pushed on its own). */}
            <div className="mt-3">
              {backupOn !== null && <BackupSwitch on={backupOn} encrypts={encryptsBackup} busy={syncing} onChoose={(choice) => void chooseBackup(choice)} />}
            </div>
            {lastSync && (
              <p className="text-[11px] mt-2 flex items-center gap-1.5" style={{ color: T.jade }}>
                <span className="inline-block w-1.5 h-1.5 rounded-full" style={{ background: T.jade }} />
                {t("Last synced: {when}", { when: dayAndTime(lastSync) })}
              </p>
            )}
          </div>

          {/* U9 (owner, session 33; heading approved): the copy-replacing controls, collapsed by default. */}
          <button
            type="button"
            onClick={() => setAdvancedOpen((v) => !v)}
            aria-expanded={advancedOpen}
            aria-controls="advanced-sync"
            className="w-full flex items-center justify-between gap-2 text-start text-xs font-semibold py-1"
            style={{ color: T.mute }}
          >
            <span>{t("Advanced: replace one copy with the other")}</span>
            <span aria-hidden="true" style={{ transform: advancedOpen ? "rotate(180deg)" : "none", display: "inline-block" }}>▾</span>
          </button>
          <div id="advanced-sync" className={advancedOpen ? "space-y-4" : "hidden space-y-4"}>
            <div>
              <p className="text-xs mb-2" style={{ color: T.mute }}>
                {t("Merge this device with your other device's data (both sides' transactions kept, edit conflicts resolved automatically):")}
              </p>
              <button
                onClick={handleMerge}
                disabled={syncing || backupOn === false}
                aria-describedby={backupOn === false ? "merge-off" : undefined}
                className="w-full px-5 py-2.5 rounded-xl text-sm font-semibold transition-all hover:opacity-90 disabled:opacity-50 flex items-center justify-center gap-2"
                style={{ background: T.jade, color: T.ink }}
              >
                {syncing ? `⏳ ${t("Merging…")}` : `⇄ ${t("Merge")}`}
              </button>
              {/* F2: off only once backup is known to be off; while the page reads (or can't read) this device's data,
                  Merge is as it was, and its handler refuses with backup off. */}
              {backupOn === false && (
                <p id="merge-off" className="text-xs mt-2" style={{ color: T.mute }}>{said(MERGE_OFF)}</p>
              )}
              {/* TODO 153 (owner, 2026-12-09, D1): Push is gone; the last resort. The recovery-code sentence comes last, so
                  "it" in the one before still reads as the new backup. */}
              <p className="text-xs mt-2" style={{ color: T.mute }}>
                {t("To make your backup this device's copy instead, turn backup off with \"Turn off and delete the server copy\", then turn it on again: this device's copy is uploaded as the new backup. Your other devices merge with it at their next sync, so anything they added or deleted comes back. The recovery code that restores your backup becomes this device's.")}
              </p>
            </div>
            <div>
              <p className="text-xs mb-2" style={{ color: T.mute }}>
                {t("Restore data from the database (overwrites this device's copy entirely; e.g. on a new device):")}
              </p>
              <button
                onClick={handlePull}
                disabled={syncing}
                className="w-full px-5 py-2.5 rounded-xl text-sm font-semibold transition-all hover:opacity-90 disabled:opacity-50 flex items-center justify-center gap-2"
                style={{ background: T.line, color: T.text }}
              >
                {syncing ? `⏳ ${t("Restoring…")}` : `⬇ ${t("Restore from database")}`}
              </button>
            </div>
          </div>

          <div role="status">{syncMsg && (
            <p className="text-xs" style={{ color: syncMsg.startsWith("✓") ? T.jade : T.coral }}>
              {said(syncMsg)}
            </p>
          )}</div>
        </div>

        {/* About & Help */}
        <div
          className="rounded-2xl p-6 space-y-3"
          style={{ background: T.panel, border: `1px solid ${T.line}` }}
        >
          <h2 className="text-sm font-semibold" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>
            {t("App info")}
          </h2>
          <Link
            href="/about"
            className="flex items-center justify-between w-full px-4 py-3 rounded-xl text-sm transition-all hover:opacity-80"
            style={{ background: T.panelSoft, color: T.text }}
          >
            <span>{t("About ESSA · FAQ · Contact")}</span>
            <span style={{ color: T.mute }}>{onward()}</span>
          </Link>
          <Link
            href="/security"
            className="flex items-center justify-between w-full px-4 py-3 rounded-xl text-sm transition-all hover:opacity-80"
            style={{ background: T.panelSoft, color: T.text }}
          >
            <span>{t("Trust & Security")}</span>
            <span style={{ color: T.mute }}>{onward()}</span>
          </Link>
          {/* PWA P5 (owner-approved, 2026-11-05): which version this device runs, and a check for a newer one. */}
          <VersionCheck />
        </div>

        {/* Your data */}
        <div
          className="rounded-2xl p-6 space-y-4"
          style={{ background: T.panel, border: `1px solid ${T.line}` }}
        >
          <div>
            <h2 className="text-sm font-semibold" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>
              {t("Your data")}
            </h2>
            <p className="text-xs mt-1" style={{ color: T.mute }}>
              {t("Download your data. Transactions you've deleted aren't included. Yours to keep, move elsewhere, or back up by hand.")}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              onClick={handleExport}
              disabled={downloading !== null}
              className="px-5 py-2.5 rounded-xl text-sm font-semibold transition-all hover:opacity-90 disabled:opacity-50 flex items-center gap-2"
              style={{ background: T.line, color: T.text }}
            >
              {downloading === "data" ? `⏳ ${t("Preparing…")}` : `⬇ ${t("Download my data")}`}
            </button>
            <button
              onClick={handleDownloadPdf}
              disabled={downloading !== null}
              className="px-5 py-2.5 rounded-xl text-sm font-semibold transition-all hover:opacity-90 disabled:opacity-50 flex items-center gap-2"
              style={{ background: T.line, color: T.text }}
            >
              {downloading === "pdf" ? `⏳ ${t("Preparing…")}` : `⬇ ${t("Download as PDF")}`}
            </button>
            <label
              className="px-5 py-2.5 rounded-xl text-sm font-semibold transition-all hover:opacity-90 flex items-center gap-2 cursor-pointer"
              style={{ background: T.line, color: T.text, opacity: importing ? 0.5 : 1 }}
            >
              {importing ? `⏳ ${t("Restoring…")}` : `📁 ${t("Import from file")}`}
              <input
                type="file"
                accept="application/json,.json"
                onChange={handleImportFile}
                disabled={importing}
                className="hidden"
              />
            </label>
          </div>
          <div role="status">{downloadMsg && (
            <p className="text-xs" style={{ color: downloadMsg.startsWith("✓") ? T.jade : T.coral }}>
              {downloadMsg}
            </p>
          )}</div>
          <div role="status">{importMsg && (
            <p className="text-xs" style={{ color: importMsg.startsWith("✓") ? T.jade : T.coral }}>
              {importMsg}
            </p>
          )}</div>
          <p className="text-[10px]" style={{ color: T.mute }}>
            {t("Import from file restores a file you downloaded here before. It replaces this device's data, and your backup too if backup is on.")}
          </p>

          {/* PDF report options */}
          <div className="rounded-xl px-4 py-3 space-y-3" style={{ background: T.panelSoft }}>
            <div className="flex gap-2">
              {([
                { key: false, label: t("Summary PDF") },
                { key: true, label: t("Detailed PDF") },
              ] as const).map((opt) => (
                <button
                  key={String(opt.key)}
                  onClick={() => setPdfDetailed(opt.key)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium transition-all"
                  style={{
                    background: pdfDetailed === opt.key ? T.jade + "22" : T.ink,
                    border: `1px solid ${pdfDetailed === opt.key ? T.jade : T.line}`,
                    color: pdfDetailed === opt.key ? T.jade : T.mute,
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {pdfDetailed && (
              <div>
                <p className="text-[11px] mb-1.5" style={{ color: T.mute }}>
                  {t("Include transactions from this date range (leave blank for all time):")}
                </p>
                {/* Session 20, item 2: wraps on a narrow screen (at 390px the second field was cut off).
                    Session 21, item 2: the app's own date field (DD / MM / YYYY), not the browser's (mm/dd/yyyy
                    in a US-English browser); each only as wide as its boxes, and blank still means all time. */}
                <div className="flex flex-wrap items-center gap-2">
                  <DateFieldDMY value={pdfDateFrom} onChange={setPdfDateFrom} allowEmpty style={{ width: "auto" }} />
                  <span className="text-xs" style={{ color: T.mute }}>{t("to")}</span>
                  <DateFieldDMY value={pdfDateTo} onChange={setPdfDateTo} allowEmpty style={{ width: "auto" }} />
                </div>
              </div>
            )}
          </div>

          {/* PWA P3 (owner-approved, 2026-11-05): what this browser says about keeping the data, and the ask. */}
          <StorageKeep />
        </div>

        {/* Analytics opt-in */}
        <div
          className="rounded-2xl p-6 space-y-4"
          style={{ background: T.panel, border: `1px solid ${T.line}` }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="analytics-heading" className="text-sm font-semibold" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>
                {t("Help improve ESSA")}
              </h2>
              <p className="text-xs mt-1" style={{ color: T.mute }}>
                {t("On by default, sends anonymous counts for a handful of named actions (like completing onboarding steps), no third-party tracker, no identity attached, never your financial data. Turn it off anytime.")}
              </p>
            </div>
            <button
              onClick={toggleAnalytics}
              role="switch"
              aria-checked={analyticsOn}
              aria-labelledby="analytics-heading" // A11Y-04: named by the heading beside it
              className="flex-shrink-0 w-11 h-6 rounded-full relative transition-colors"
              style={{ background: analyticsOn ? T.jade : T.line }}
            >
              <span
                className="absolute top-0.5 w-5 h-5 rounded-full transition-all"
                style={{ background: T.ink, insetInlineStart: analyticsOn ? "22px" : "2px" }}
              />
            </button>
          </div>
        </div>

        {/* Session 28, item 3 (owner; wording approved, merged in session 29): copies kept on this device. */}
        {keptCopies.length > 0 && (
          <div className="rounded-2xl p-6 space-y-4" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
            <h2 className="text-sm font-semibold" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>{t("Copies kept on this device")}</h2>
            <p className="text-xs leading-relaxed" style={{ color: T.mute }}>{t("These are copies of data ESSA couldn't open or read, kept so nothing is lost. To try one again, after an update for example, enter your password, or the one you had when it was kept. If it opens, it's merged into your data.")}</p>
            <p className="text-xs" style={{ color: T.mute }}>{tn(keptCopies.length, "{n} copy kept", "{n} copies kept")}</p>
            {keptCopies.map((c) => (
              <div key={c.key} className="space-y-2 pt-3" style={{ borderTop: `1px solid ${T.line}` }}>
                <p className="text-sm" style={{ color: T.text }}>{t("Kept on {day} at {time}", { day: fmtDate(isoLocalDay(new Date(c.keptAt))), time: localTime(c.keptAt) })}</p>
                <Field label={t("Password it was locked with")} type="password" value={copyPasswords[c.key] ?? ""} onChange={(v) => setCopyPasswords((m) => ({ ...m, [c.key]: v }))} placeholder="••••••••" autoComplete="off" />
                <button
                  onClick={() => handleOpenCopy(c.key)}
                  disabled={!copyPasswords[c.key]}
                  className="px-5 py-2.5 rounded-xl text-sm font-semibold transition-all hover:opacity-90 disabled:opacity-50"
                  style={{ background: T.brass, color: T.ink }}
                >
                  {t("Open and merge")}
                </button>
                <div role="status">{copyMsgs[c.key] && <p className="text-xs" style={{ color: T.mute }}>{said(copyMsgs[c.key])}</p>}</div>
              </div>
            ))}
          </div>
        )}

        {/* Danger zone */}
        <div
          className="rounded-2xl p-6 space-y-4"
          style={{ background: T.panel, border: `1px solid ${T.coral}30` }}
        >
          <h2 className="text-sm font-semibold" style={{ color: T.coral, fontFamily: "Spectral, Georgia, serif" }}>
            {t("Danger zone")}
          </h2>
          {resetCounts && backupOn !== null && (
            <ResetDataPanel counts={resetCounts} backupOn={backupOn} onConfirm={handleResetData} hasKeptCopy={!!session && hasUnreadableCopies(session.userId)} />
          )}
          <div role="status">{resetMsg && <p className="text-xs" style={{ color: T.mute }}>{resetMsg}</p>}</div>
          {!showDelete ? (
            <button
              onClick={() => setShowDelete(true)}
              className="px-5 py-2.5 rounded-xl text-sm font-semibold transition-all hover:opacity-90"
              style={{ background: T.coral + "18", color: T.coral, border: `1px solid ${T.coral}40` }}
            >
              {t("Delete account & all data")}
            </button>
          ) : (
            <div className="space-y-3">
              <p className="text-xs" style={{ color: T.mute }}>
                {tx("This will permanently delete your account and all financial data. Type {word} to confirm.", { word: <strong style={{ color: T.coral }}>{t("delete")}</strong> })}
              </p>
              <Field
                label={t("Type {word} to confirm", { word: t("delete") })}
                value={deleteConfirm}
                onChange={setDeleteConfirm}
                placeholder={t("delete")}
              />
              <div className="flex gap-2">
                <button
                  onClick={handleDelete}
                  disabled={!typedDelete(deleteConfirm)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold transition-all disabled:opacity-40"
                  style={{ background: T.coral, color: T.ink }}
                >
                  {t("Delete permanently")}
                </button>
                <button
                  onClick={() => { setShowDelete(false); setDeleteConfirm(""); }}
                  className="px-4 py-2 rounded-xl text-sm transition-all"
                  style={{ color: T.mute }}
                >
                  {t("Cancel")}
                </button>
              </div>
            </div>
          )}
        </div>

      </div>

      {signOutDialog}
      {confirmingEmail && session && (
        <ConfirmEmailDialog
          session={session}
          onConfirmed={() => { setConfirmingEmail(false); setEmailJustConfirmed(true); void chooseBackup("on", true); }}
          onClose={() => setConfirmingEmail(false)}
        />
      )}
      {newRecoveryCode && (
        <RecoveryCodeModal code={newRecoveryCode} note={newRecoveryNote} onContinue={() => { void confirmRecoveryCodeSaved(); setNewRecoveryCode(null); setNewRecoveryNote(undefined); }} />
      )}
    </div>
  );
}
