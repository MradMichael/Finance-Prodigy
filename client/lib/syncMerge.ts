/**
 * SYNC-1 step 2 (DI-08, 2026-10-06): merging two devices' copies of an
 * account, beyond transactions.
 *
 * Stage 1 reproduced the loss this exists to stop: the conflict merge kept the
 * merging device's copy of every field except transactions, so another
 * device's wishlist items, categories, rules, tracked-balance check-ins and
 * period closes were discarded with no notice.
 *
 * What merges, and by what rule (owner's decisions, 2026-10-06):
 *   * the wishlist (by id), custom categories (by value), category rules (by
 *     id): union, the later edit wins (`updatedAt`), a recorded deletion beats
 *     any copy (`deletedKeys`);
 *   * tracked balances (by id): when both devices checked in, the LATER
 *     check-in wins, judged by the baseline instant `startingAt`. That's Phase
 *     3's "never move a baseline backwards", applied across devices;
 *   * period closes (by cycle and closedAt): union. A reopen beats a live
 *     copy. Two live closes of one cycle: the earlier stands, and the later
 *     is superseded, undone the way a reopen undoes it, keeping its notes.
 * Transactions keep Phase 2.7's engine, which since 2026-10-07 compares content
 * and breaks ties with the same helpers (lib/canonical.ts). Everything else
 * (settings, goals, debts, recurring items, assets, cards, the histories)
 * keeps this device's copy, as before. The divergence notice names what
 * differed.
 *
 * Every rule is order-independent: which device is "local" never changes what
 * wins. Equal edit times with different content are broken by comparing the
 * two records' canonical text, the same way from both sides.
 */
import {
  mergeTransactions, undoCloseEffects, periodCloseKey, closeInForceOn, DELETED_COLLECTIONS,
  deletedKeySet, itemKeysByCollection, recordDeletion, restoreGeneration, SETTING_KEYS, type SettingKey,
  type LocalFinancials, type PeriodClose, type TrackedBalance, type DeletedKeys, type Tombstone, type RevivedKeys, type MergeTransactionsResult,
  type StoredCard, type StoredRecurring, type StoredTransaction, type Currency,
} from "./localData";

import { stableStringify, tieBreak } from "./canonical";
import { fingerprint, transactionFingerprint, settingValue, seenOf, SETTING_FIELDS, type SeenMap, type SeenKind } from "./syncSeen";
import { closeLabelLong } from "./period";
import { mergeCurrencyBook } from "./currencyBook";
import type { ClosedEdit } from "./closedEditNotice";
import type { ResetElsewhere } from "./resetNotice";
import { mergeRecentlyDeleted } from "./recentlyDeleted";
import { settleConcurrentCorrections, type CorrectionClash } from "./concurrentCorrections";

export type { Tombstone } from "./localData";
export { stableStringify } from "./canonical";

const instant = (s: string | undefined) => (s ? new Date(s).getTime() : -Infinity);

/**
 * Union by key; the later `updatedAt` wins (absent sorts as older than any
 * edit); a key in `tombstones` is dropped whatever either copy says, unless
 * its record is a revival (a restore brought it back).
 */
export function mergeByKey<T extends { updatedAt?: string }>(
  local: T[], server: T[], keyOf: (t: T) => string, tombstones: Tombstone[] = [], revived?: Record<string, number>,
): T[] {
  const deleted = deletedKeySet(tombstones, revived);
  const serverByKey = new Map(server.map((s) => [keyOf(s), s]));
  const localKeys = new Set(local.map(keyOf));
  const out: T[] = [];
  for (const l of local) {
    const k = keyOf(l);
    if (deleted.has(k)) continue;
    const s = serverByKey.get(k);
    if (!s) { out.push(l); continue; }
    const tl = instant(l.updatedAt), ts = instant(s.updatedAt);
    out.push(tl !== ts ? (tl > ts ? l : s) : stableStringify(l) === stableStringify(s) ? l : tieBreak(l, s));
  }
  for (const s of server) {
    const k = keyOf(s);
    if (!localKeys.has(k) && !deleted.has(k)) out.push(s);
  }
  return out;
}

/**
 * Which of two deletion records for one key stands: the later restore
 * generation; then the earlier time, as before -- which only picks the
 * record kept, never whether the key is deleted (revivals decide that, in
 * deletedKeySet and mergeTransactions). No clock decides anything.
 */
function outranks(t: Tombstone, seen: Tombstone): boolean {
  const gt = t.gen ?? 0, gs = seen.gen ?? 0;
  if (gt !== gs) return gt > gs;
  return t.deletedAt < seen.deletedAt;
}

/** Union by key; when both have one, the record that outranks stands. */
function mergeTombstones(a: Tombstone[] = [], b: Tombstone[] = []): Tombstone[] {
  const byKey = new Map<string, Tombstone>();
  for (const t of [...a, ...b]) {
    const seen = byKey.get(t.key);
    if (!seen || outranks(t, seen)) byKey.set(t.key, t);
  }
  return [...byKey.values()];
}

function mergeDeletedKeys(a: DeletedKeys | undefined, b: DeletedKeys | undefined): DeletedKeys | undefined {
  if (!a && !b) return undefined;
  const out: DeletedKeys = {};
  for (const k of DELETED_COLLECTIONS) {
    const merged = mergeTombstones(a?.[k], b?.[k]);
    if (merged.length) out[k] = merged;
  }
  return out;
}

/** Union of two revival maps; per key, the later generation. */
function mergeRevivedKeys(a: RevivedKeys | undefined, b: RevivedKeys | undefined): RevivedKeys | undefined {
  if (!a && !b) return undefined;
  const out: RevivedKeys = {};
  for (const k of DELETED_COLLECTIONS) {
    const merged: Record<string, number> = { ...(a?.[k] ?? {}) };
    for (const [key, gen] of Object.entries(b?.[k] ?? {})) merged[key] = Math.max(merged[key] ?? 0, gen);
    if (Object.keys(merged).length) out[k] = merged;
  }
  return out;
}

/**
 * Restoring an export file (Profile → import) after a reset (DI-13 follow-up,
 * owner, sessions 3-4): the restore must win, without clocks.
 *
 * The file's data replaces this device's, as before. The deletion records are
 * this device's and the file's together, untouched, so the reset's records
 * still hold for everything the file doesn't contain. EVERY live key the file
 * holds is revived at the next restore generation (revivedKeys), which beats
 * every deletion of that key made in an earlier generation on any device --
 * including one this device never synced. Soft-deleted transactions in an
 * older file aren't live, so they aren't revived.
 *
 * Cost: one entry per live item in the file (key and generation), kept like
 * the deletion records. Undo: resetting again records deletions at this
 * generation, and at the same generation a deletion beats a revival.
 */
export function restoreFromExport(current: LocalFinancials, file: LocalFinancials, now: Date = new Date()): LocalFinancials {
  return withDeviceBackupChoice(restoreFile(current, file, now), current);
}

/**
 * Item 3b (owner, session 25): a restore never carries the backup choice
 * over. Profile's two restores, a file and "Restore from database", replace
 * this device's data but keep its `syncChoice` exactly: its own when it has
 * one, none when it has none or its record doesn't open (the backup
 * prompt then asks; localData's deviceBackupChoice reads it out of a record
 * that opens but can't be read). Before, a file without a choice dropped the device's
 * (the prompt came back saying ESSA had backed up "without asking"), and a
 * file saved with backup on turned it back on after the person had turned it
 * off. A merge already keeps this device's choice (mergeFinancials spreads
 * `...local`); sign-in on a new device still takes the account's.
 */
export function withDeviceBackupChoice(restored: LocalFinancials, current: Pick<LocalFinancials, "syncChoice"> | null): LocalFinancials {
  const out: LocalFinancials = { ...restored };
  delete out.syncChoice;
  if (current?.syncChoice) out.syncChoice = current.syncChoice;
  return out;
}

function restoreFile(current: LocalFinancials, file: LocalFinancials, now: Date): LocalFinancials {
  const gen = Math.max(restoreGeneration(current), restoreGeneration(file)) + 1;
  const revivedKeys: RevivedKeys = mergeRevivedKeys(current.revivedKeys, file.revivedKeys) ?? {};
  const live = { ...file, transactions: (file.transactions ?? []).filter((t) => t.deletedAt == null && t.purgedAt == null) } as LocalFinancials;
  const restored = itemKeysByCollection(live);
  for (const c of DELETED_COLLECTIONS) {
    if (!restored[c].length) continue;
    revivedKeys[c] = { ...(revivedKeys[c] ?? {}) };
    for (const key of restored[c]) revivedKeys[c]![key] = gen;
  }
  const deletedKeys = mergeDeletedKeys(current.deletedKeys, file.deletedKeys);
  // What was deleted lately can still be put back, unless the file brought it back.
  const recentlyDeleted = mergeRecentlyDeleted(current, file, deletedKeys, revivedKeys, now);
  return { ...file, ...(deletedKeys ? { deletedKeys } : {}), revivedKeys, ...(recentlyDeleted || file.recentlyDeleted ? { recentlyDeleted } : {}) };
}

/**
 * A restore with backup on (docs/plans/import-replaces-backup.md): restoreFromExport over what this device and the
 * server's copy hold together, plus a deletion for everything of theirs the file lacks, at the restore's own generation.
 * Another device's next merge then removes it there too, while what that device never sent is new and stays. `before`
 * carries both copies' deletion records as they were. The reset this account last had stays known: a file from before it
 * would otherwise look like another device's reset.
 */
export function restoreOverBackup(
  current: LocalFinancials, server: LocalFinancials | null, file: LocalFinancials, now: Date = new Date(),
): { restored: LocalFinancials; before: LocalFinancials } {
  const before = server ? withRecords(current, mergeDeletedKeys(current.deletedKeys, server.deletedKeys), mergeRevivedKeys(current.revivedKeys, server.revivedKeys)) : current;
  const restored = restoreFromExport(before, file, now);
  const inFile = itemKeysByCollection(file), here = itemKeysByCollection(current), there = server ? itemKeysByCollection(server) : null;
  let deletedKeys: DeletedKeys = restored.deletedKeys ?? {};
  for (const c of DELETED_COLLECTIONS) {
    const kept = new Set(inFile[c]);
    for (const key of new Set([...here[c], ...(there?.[c] ?? [])])) {
      if (!kept.has(key)) deletedKeys = recordDeletion({ deletedKeys, revivedKeys: restored.revivedKeys }, c, key, now);
    }
  }
  const resetAt = server?.resetAt ?? current.resetAt ?? file.resetAt;
  return { restored: { ...withRecords(restored, deletedKeys, restored.revivedKeys), ...(resetAt ? { resetAt } : {}) }, before };
}

/** The copy with these deletion records and revivals, each left out when there are none. */
function withRecords(d: LocalFinancials, deletedKeys: DeletedKeys | undefined, revivedKeys: RevivedKeys | undefined): LocalFinancials {
  const some = deletedKeys && DELETED_COLLECTIONS.some((c) => (deletedKeys[c] ?? []).length > 0);
  return { ...d, ...(some ? { deletedKeys } : {}), ...(revivedKeys ? { revivedKeys } : {}) };
}

/**
 * Tracked balances: the later check-in wins. A check-in (and a close) moves
 * `startingAt`, the baseline instant, so the copy with the later one holds
 * the newer observation. Equal baselines fall back to the later recorded
 * check (`actualBalanceDate`), then to the deterministic tie-break.
 */
/** Two copies of one tracked balance: the later re-anchor, then the later check-in, then the content tie-break. */
function pickTrackedBalance(a: TrackedBalance, b: TrackedBalance): TrackedBalance {
  const sa = a.startingAt ?? "", sb = b.startingAt ?? "";
  if (sa !== sb) return sa > sb ? a : b;
  const ca = a.actualBalanceDate ?? "", cb = b.actualBalanceDate ?? "";
  if (ca !== cb) return ca > cb ? a : b;
  return stableStringify(a) === stableStringify(b) ? a : tieBreak(a, b);
}

/**
 * A restored file's balance is usually the older check, so the rule above would put the newer one back
 * (docs/plans/import-replaces-backup.md). A restore raises the generation of every key it holds: the side that has a later
 * one restored the balance, and the other side takes it, unless that side changed the balance since this device's last
 * sync. Without a record of that sync, or with equal generations, the rule above decides.
 */
type RestoreMarks = { local?: Record<string, number>; server?: Record<string, number>; seen?: Record<string, string> };
function restoredBalance(l: TrackedBalance, s: TrackedBalance, marks: RestoreMarks): TrackedBalance | null {
  const gl = marks.local?.[l.id] ?? 0, gs = marks.server?.[l.id] ?? 0, base = marks.seen?.[l.id];
  if (gl === gs || base === undefined) return null;
  const [restored, other] = gl > gs ? [l, s] : [s, l];
  return fingerprint(other) === base ? restored : null;
}

function mergeTrackedBalances(local: TrackedBalance[], server: TrackedBalance[], tombstones: Tombstone[], revived: Record<string, number> | undefined, marks: RestoreMarks): TrackedBalance[] {
  const deleted = deletedKeySet(tombstones, revived);
  const serverById = new Map(server.map((s) => [s.id, s]));
  const localIds = new Set(local.map((l) => l.id));
  const out: TrackedBalance[] = [];
  for (const l of local) {
    if (deleted.has(l.id)) continue;
    const s = serverById.get(l.id);
    out.push(s ? restoredBalance(l, s, marks) ?? pickTrackedBalance(l, s) : l);
  }
  for (const s of server) if (!localIds.has(s.id) && !deleted.has(s.id)) out.push(s);
  return out;
}

const closeKey = periodCloseKey;
const spanKey = (c: PeriodClose) => `${c.cycleKey}|${c.rangeStart}|${c.rangeEnd}`;
const earlier = (a: string | undefined, b: string | undefined) => (a && b ? (a < b ? a : b) : a ?? b);

export interface ReplacedClose { superseded: PeriodClose; standing: PeriodClose }

/**
 * Period closes, record by record. A close is append-only apart from its
 * tombstones, so the same record on both sides differs only in
 * `reopenedAt`/`supersededAt`, and the earlier of each is kept. Then two live
 * closes of one span: the earlier `closedAt` stands, the rest are superseded
 * at `at`, which also stamps `reopenedAt`.
 */
function mergeCloses(local: PeriodClose[], server: PeriodClose[], at: string): { closes: PeriodClose[]; replaced: ReplacedClose[] } {
  const serverByKey = new Map(server.map((s) => [closeKey(s), s]));
  const localKeys = new Set(local.map(closeKey));
  const combined: PeriodClose[] = [];
  for (const l of local) {
    const s = serverByKey.get(closeKey(l));
    if (!s) { combined.push(l); continue; }
    const { reopenedAt: _lr, supersededAt: _ls, ...lRest } = l;
    const { reopenedAt: _sr, supersededAt: _ss, ...sRest } = s;
    const body = stableStringify(lRest) === stableStringify(sRest) ? lRest : tieBreak(lRest, sRest);
    const reopenedAt = earlier(l.reopenedAt, s.reopenedAt);
    const supersededAt = earlier(l.supersededAt, s.supersededAt);
    combined.push({ ...body, ...(reopenedAt ? { reopenedAt } : {}), ...(supersededAt ? { supersededAt } : {}) } as PeriodClose);
  }
  for (const s of server) if (!localKeys.has(closeKey(s))) combined.push(s);

  const bySpan = new Map<string, PeriodClose[]>();
  for (const c of combined) {
    if (c.reopenedAt || c.supersededAt) continue;
    bySpan.set(spanKey(c), [...(bySpan.get(spanKey(c)) ?? []), c]);
  }
  const replaced: ReplacedClose[] = [];
  const supersede = new Map<string, PeriodClose>();
  for (const group of bySpan.values()) {
    if (group.length < 2) continue;
    const sorted = group.slice().sort((a, b) => (a.closedAt !== b.closedAt ? a.closedAt.localeCompare(b.closedAt) : stableStringify(a).localeCompare(stableStringify(b))));
    const standing = sorted[0];
    for (const later of sorted.slice(1)) {
      const marked = { ...later, supersededAt: at, reopenedAt: later.reopenedAt ?? at };
      supersede.set(closeKey(later), marked);
      replaced.push({ superseded: marked, standing });
    }
  }
  return { closes: combined.map((c) => supersede.get(closeKey(c)) ?? c), replaced };
}

/**
 * Session 38 (the sync proof): closes live on this device that the merged copy
 * holds superseded by the OTHER device's merge (so not in this merge's
 * `replaced`), each with the close that stands. Without it, a device whose
 * later close reached the server first was undone without a word. Once the
 * merged copy is stored, the close isn't live here, so it's said once.
 */
function supersededElsewhere(liveHere: Set<string>, merged: PeriodClose[], replaced: ReplacedClose[]): ReplacedClose[] {
  const thisMerge = new Set(replaced.map((r) => closeKey(r.superseded)));
  const out: ReplacedClose[] = [];
  for (const m of merged) {
    if (!m.supersededAt || !liveHere.has(closeKey(m)) || thisMerge.has(closeKey(m))) continue;
    const standing = merged.find((c) => spanKey(c) === spanKey(m) && !c.reopenedAt && !c.supersededAt);
    if (standing) out.push({ superseded: m, standing });
  }
  return out;
}

/**
 * Session 38 (approved, session 39): the other side of supersededElsewhere.
 * Another device's close that lost to the close live on THIS device, each with
 * that standing close: undone in this merge (the other close arrived live), or
 * arriving already undone by the other device's merge. A close this device
 * already holds isn't new, so once stored it's said once.
 */
function undoneElsewhere(liveHere: Set<string>, heldHere: Set<string>, merged: PeriodClose[], replaced: ReplacedClose[]): ReplacedClose[] {
  const out = replaced.filter((r) => !liveHere.has(closeKey(r.superseded)) && liveHere.has(closeKey(r.standing)));
  const thisMerge = new Set(replaced.map((r) => closeKey(r.superseded)));
  for (const m of merged) {
    if (!m.supersededAt || heldHere.has(closeKey(m)) || thisMerge.has(closeKey(m))) continue;
    const standing = merged.find((c) => spanKey(c) === spanKey(m) && !c.reopenedAt && !c.supersededAt);
    if (standing && liveHere.has(closeKey(standing))) out.push({ superseded: m, standing });
  }
  return out;
}

/**
 * For one device's copy: undo every close the merge marked reopened or
 * superseded but that this copy still holds live, using the reopen rule
 * (undoCloseEffects). Later closes first, so each undo sees the state it
 * left. The stamp is the merged record's own `reopenedAt`, so both devices
 * produce the same rows.
 */
function applyMergedUndos(side: LocalFinancials, merged: PeriodClose[]): LocalFinancials {
  const liveHere = new Map((side.periodCloses ?? []).filter((c) => !c.reopenedAt).map((c) => [closeKey(c), c]));
  const undone = merged.filter((m) => m.reopenedAt && liveHere.has(closeKey(m))).sort((a, b) => b.closedAt.localeCompare(a.closedAt));
  let d = side;
  for (const m of undone) d = undoCloseEffects(d, liveHere.get(closeKey(m))!, m.reopenedAt!);
  return d;
}

/** The fields mergeFinancials combines; every other field is this device's copy. */
export const MERGED_FIELDS = [
  "transactions", "trackedBalances", "wishlist", "customCategories", "categoryRules", "periodCloses", "deletedKeys", "revivedKeys",
  "clashRecords", "transactionClashRecords", "balanceClashRecords", "correctionClashRecords", "trips", "foreignEntries", "moneyLent", "recentlyDeleted",
] as const satisfies readonly (keyof LocalFinancials)[];

/**
 * Plan H 5b: the fields the fingerprint rule also combines, when this device
 * has a record of its last sync. Without one they stay this device's copy.
 */
export const RULE_FIELDS = [
  "goals", "debts", "recurring", "assets", "cards", "settingsUpdatedAt",
  "income", "lbpRate", "lbpRateUpdatedAt", "budgetRule", "budgetCustomNeeds", "budgetCustomWants", "budgetSplitHealedAt", "budgetSplitHealedFrom",
  "cycleStartDay", "cycleStartDayChangedAt", "emergencyFundTargetMonths",
  "incomeHistory", "lbpRateHistory", "budgetRuleHistory", "netWorthHistory",
  "lbpRateLog", // plan J (merged in session 23, bafa688)
] as const satisfies readonly (keyof LocalFinancials)[];

export interface MergeFinancialsResult {
  data: LocalFinancials;
  /** Plan H 5b: two-sided changes settled by edit time, for the notice. Empty without fingerprints. */
  clashes: MergeClash[];
  transactions: MergeTransactionsResult;
  /** Each side's transactions after the close undos, for naming what a conflict overrode. */
  localTransactions: LocalFinancials["transactions"];
  serverTransactions: LocalFinancials["transactions"];
  /** Closes that were live on THIS device and lost to another device's earlier close of the same cycle (session 38: undone in this merge or in the other device's). */
  supersededFromLocal: ReplacedClose[];
  /** Session 38 (approved, session 39): another device's close undone because the close live on THIS device is earlier. */
  closesUndoneElsewhere: ReplacedClose[];
  /** Item 7 (owner): the other device's one-sided edits to transactions inside a closed cycle, for the notice (owner-approved wording, session 9). */
  closedEdits: ClosedEdit[];
  /** Session 10, item 2: another device's "Reset all data", when this merge cleared something this device held (an item, or a setting: session 11). */
  resetElsewhere?: ResetElsewhere;
}

/**
 * Session 12, item 2 (owner): a reset is new to this device when the server
 * copy carries one that this device's copy doesn't. Clock-free: no two
 * devices' reset moments are ordered. Undefined when there's none.
 */
function newReset(local: LocalFinancials, server: LocalFinancials): string | undefined {
  return server.resetAt && server.resetAt !== local.resetAt ? server.resetAt : undefined;
}

/**
 * Session 12, item 2 (owner): a new reset keeps every change this device made
 * since its own last sync, judged against its record (fingerprint base), never
 * by an edit time. Settings: from this device when changed since its last
 * sync, else the reset copy's. With no record, nothing can be shown to be
 * unsynced, and the reset is taken whole.
 */
function withResetSettings(merged: LocalFinancials, local: LocalFinancials, server: LocalFinancials, seen: SeenMap | null | undefined): LocalFinancials {
  const base = seen?.kinds.settings;
  const patch: Record<string, unknown> = {};
  const stamps: Partial<Record<SettingKey, string>> = { ...(merged.settingsUpdatedAt ?? {}) };
  for (const key of SETTING_KEYS) {
    const was = seenSetting(base, key);
    const from = was !== undefined && fingerprint(settingValue(local, key)) !== was ? local : server;
    for (const f of SETTING_FIELDS[key]) patch[f] = from[f];
    const stamp = from.settingsUpdatedAt?.[key];
    if (stamp) stamps[key] = stamp; else delete stamps[key];
  }
  return { ...merged, ...patch, settingsUpdatedAt: Object.keys(stamps).length ? stamps : undefined } as LocalFinancials;
}

/** The kind of this device's record that fingerprints each collection a reset clears (where there is one). */
const RESET_SEEN_KIND: Partial<Record<(typeof DELETED_COLLECTIONS)[number], SeenKind>> = {
  transactions: "transactions", goals: "goals", debts: "debts", recurring: "recurring", assets: "assets",
  wishlist: "wishlist", customCategories: "customCategories", categoryRules: "categoryRules", trips: "trips", foreignEntries: "foreignEntries", moneyLent: "moneyLent",
};

/**
 * Session 12, item 2 (owner): items too. An item the new reset deleted that
 * this device changed since its last sync is revived over the reset's
 * deletion record, one generation above it (revivals win by generation, no
 * clocks), so every device keeps it; a later reset is recorded at that
 * generation and clears it again. No record, or no fingerprint for the
 * collection: the reset's deletion stands.
 */
function reviveChangedSinceSync(local: LocalFinancials, server: LocalFinancials, at: string, seen: SeenMap, revived: RevivedKeys | undefined): RevivedKeys | undefined {
  const mine = seenOf(local);
  let out = revived;
  for (const c of DELETED_COLLECTIONS) {
    const kind = RESET_SEEN_KIND[c];
    const base = kind ? seen.kinds[kind] : undefined;
    if (!kind || !base) continue;
    for (const t of server.deletedKeys?.[c] ?? []) {
      if (t.deletedAt !== at) continue;
      const now = mine.kinds[kind]?.[t.key], was = base[t.key];
      if (now === undefined || was === undefined || now === was) continue;
      const gen = (t.gen ?? 0) + 1;
      out = { ...(out ?? {}), [c]: { ...(out?.[c] ?? {}), [t.key]: Math.max(out?.[c]?.[t.key] ?? 0, gen) } };
    }
  }
  return out;
}

/**
 * Session 10, item 2: the server copy carries a reset new to this device
 * (session 12: by identity, not by order), and the merge cleared something
 * this device held: an item, by a deletion recorded at that reset's moment
 * (resetFinancials stamps both alike), or (session 11) a setting, now the
 * reset copy's. `kept`: something of this device's own survived: an item the
 * server copy doesn't hold, or a setting changed here since its last sync.
 */
function resetClearedHere(local: LocalFinancials, server: LocalFinancials, merged: LocalFinancials): ResetElsewhere | undefined {
  const at = newReset(local, server);
  if (!at) return undefined;
  const live = (d: LocalFinancials) => itemKeysByCollection({ ...d, transactions: (d.transactions ?? []).filter((t) => t.deletedAt == null && t.purgedAt == null) });
  const before = live(local), after = live(merged), onServer = live(server);
  const itemCleared = DELETED_COLLECTIONS.some((c) => {
    const atReset = new Set((server.deletedKeys?.[c] ?? []).filter((t) => t.deletedAt === at).map((t) => t.key));
    const still = new Set(after[c]);
    return before[c].some((k) => atReset.has(k) && !still.has(k));
  });
  const fp = (d: LocalFinancials, k: SettingKey) => fingerprint(settingValue(d, k));
  const settingCleared = SETTING_KEYS.some((k) => fp(local, k) !== fp(merged, k) && fp(merged, k) === fp(server, k));
  if (!itemCleared && !settingCleared) return undefined;
  const ownItem = DELETED_COLLECTIONS.some((c) => {
    const theirs = new Set(onServer[c]);
    return after[c].some((k) => !theirs.has(k));
  });
  const ownSetting = SETTING_KEYS.some((k) => fp(merged, k) !== fp(server, k));
  return { at, kept: ownItem || ownSetting };
}

/** Item 7: how a two-sided transaction conflict was settled, as the notice words it. */
function howSettled(winner: StoredTransaction, loser: StoredTransaction): "newer" | "tie" | "versions" {
  const w = winner.updatedAt ? Date.parse(winner.updatedAt) : null, l = loser.updatedAt ? Date.parse(loser.updatedAt) : null;
  if (w !== null && (l === null || w > l)) return "newer";
  return w !== null && w === l ? "tie" : "versions";
}

/**
 * DI-13: drop from one side every transaction, close and item of the five
 * this-device lists whose key either device recorded as deleted. The
 * wishlist, categories, rules and tracked balances already drop theirs in
 * mergeByKey / mergeTrackedBalances.
 */
function withoutDeleted(d: LocalFinancials, deleted: DeletedKeys | undefined, revived: RevivedKeys | undefined): LocalFinancials {
  if (!deleted) return d;
  const gone = (c: keyof DeletedKeys) => deletedKeySet(deleted[c], revived?.[c]);
  const tx = gone("transactions"), cl = gone("periodCloses");
  const keep = <T extends { id: string }>(list: T[] | undefined, set: Set<string>) => (list ?? []).filter((x) => !set.has(x.id));
  return {
    ...d,
    transactions: (d.transactions ?? []).filter((t) => !tx.has(t.id)),
    periodCloses: (d.periodCloses ?? []).filter((c) => !cl.has(closeKey(c))),
    goals: keep(d.goals, gone("goals")),
    debts: keep(d.debts, gone("debts")),
    recurring: keep(d.recurring, gone("recurring")),
    assets: keep(d.assets, gone("assets")),
    cards: keep(d.cards, gone("cards")),
  };
}

/** A two-sided change the fingerprint rule settled by edit time (plan H 5b), for the notice to name. */
export type MergeClash =
  | { kind: "goal" | "debt" | "recurring" | "wishlist" | "trip" | "foreignEntry" | "lent" | "category" | "rule" | "trackedBalance"; name: string; later: boolean }
  // TODO 145's E3 (owner-decided 2026-12-01; schema v11): an asset's value lives only in the asset, so when the two values
  // differ (both figures) the record keeps them and the asset's currency, and the notice says them. Older records have none.
  | { kind: "asset"; name: string; later: boolean; kept?: number; other?: number; currency?: Currency }
  | { kind: "setting"; setting: SettingKey; kept: unknown; other: unknown }
  // Item 7 (owner, session 8): a transaction both devices changed, as a clash
  // record only, so the overridden device is told in the approved transaction
  // sentences; the merging device names it from the merge's own conflicts.
  // `how`: "newer" (the kept copy's edit time is later, or only it has one),
  // "tie" (the same time), "versions" (neither has one).
  | { kind: "transaction"; name: string; kept: number | null; other: number | null; how: "newer" | "tie" | "versions"; keptCurrency?: Currency; otherCurrency?: Currency }
  // Phase 2.8.5d: two devices' corrections to one account (lib/concurrentCorrections.ts).
  | Omit<CorrectionClash, "id">;

/**
 * Plan H 5d (owner, session 6): a settled clash as the copy keeps it, so every
 * device says it once, the overridden one included. `key` is the record's id
 * (a setting's name for a setting). `id` is a fingerprint of the clash and
 * the two versions, so the same clash merged on two devices is one record.
 */
export type ClashRecord = MergeClash & { id: string; at: string; key: string };
/** Days a clash record stays in the copy after the merge that made it (defined in localData, which drops older ones at every open). */
export { CLASH_RECORD_DAYS } from "./localData";
import { CLASH_RECORD_DAYS } from "./localData";

/** A clash as the merge found it: the kept and other versions, fingerprinted for the record's id. */
interface Settled { clash: MergeClash; key: string; kept: string; other: string }

/**
 * Session 38 (approved, session 39): tracked balances both devices changed
 * since this device's last sync, judged against its record as the rule judges
 * everything else (a check-in on one side only is no clash). The kept one is
 * the one mergeTrackedBalances keeps (the later check-in); this only reports
 * it. `later`: the two differ in when they were checked, so the kept one is
 * the later; otherwise the content tie-break picked it.
 */
function balancesBothChanged(local: TrackedBalance[], server: TrackedBalance[], seen: Record<string, string>, tombstones: DeletedKeys | undefined, revived: RevivedKeys | undefined): Settled[] {
  const gone = deletedKeySet(tombstones?.trackedBalances, revived?.trackedBalances);
  const serverById = new Map(server.map((s) => [s.id, s]));
  const out: Settled[] = [];
  for (const l of local) {
    const s = serverById.get(l.id);
    if (!s || gone.has(l.id)) continue;
    const fl = fingerprint(l), fs = fingerprint(s);
    if (fl === fs) continue;
    const base = seen[l.id];
    if (base !== undefined && (fl === base || fs === base)) continue; // one side only
    const winner = pickTrackedBalance(l, s), loser = winner === l ? s : l;
    const later = (l.startingAt ?? "") !== (s.startingAt ?? "") || (l.actualBalanceDate ?? "") !== (s.actualBalanceDate ?? "");
    out.push({ clash: { kind: "trackedBalance", name: winner.name, later }, key: l.id, kept: fingerprint(winner), other: fingerprint(loser) });
  }
  return out;
}

/** Both copies' records and this merge's, once each (the earliest stays), none older than CLASH_RECORD_DAYS, oldest first. */
function mergeClashRecords(a: ClashRecord[] | undefined, b: ClashRecord[] | undefined, fresh: ClashRecord[], now: Date): ClashRecord[] {
  const cutoff = now.getTime() - CLASH_RECORD_DAYS * 86_400_000;
  const byId = new Map<string, ClashRecord>();
  for (const r of [...(a ?? []), ...(b ?? []), ...fresh]) {
    if (Date.parse(r.at) < cutoff) continue;
    const held = byId.get(r.id);
    if (!held || r.at < held.at) byId.set(r.id, r);
  }
  return [...byId.values()].sort((x, y) => (x.at !== y.at ? (x.at < y.at ? -1 : 1) : x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
}

/**
 * Plan H 5c: cards with the same type and last four digits are one card. The
 * earliest-created is kept: a card from before `createdAt` existed counts as
 * earliest, and between equals the lower id, so both devices keep the same
 * one. A card both sides hold appears once. `remap` maps each dropped id to
 * the kept card.
 */
export function collapseCards(all: StoredCard[]): { cards: StoredCard[]; remap: Map<string, StoredCard> } {
  const created = (c: StoredCard) => (c.createdAt ? Date.parse(c.createdAt) : -Infinity);
  const earlier = (a: StoredCard, b: StoredCard) => (created(a) !== created(b) ? created(a) < created(b) : a.id < b.id);
  const identity = (c: StoredCard) => `${c.type}|${c.last4}`;
  const kept = new Map<string, StoredCard>();
  for (const c of all) {
    const k = kept.get(identity(c));
    if (!k || earlier(c, k)) kept.set(identity(c), c);
  }
  const remap = new Map<string, StoredCard>();
  const cards: StoredCard[] = [];
  for (const c of all) {
    const keep = kept.get(identity(c))!;
    if (keep.id !== c.id) remap.set(c.id, keep);
    else if (!cards.some((x) => x.id === c.id)) cards.push(c);
  }
  return { cards, remap };
}

/**
 * Every reference to a dropped card, pointed at the kept one: transactions
 * (with the kept card's label) and tracked balances. Automatic, so no edit
 * time is stamped.
 */
function remapCardRefs(d: LocalFinancials, remap: Map<string, StoredCard>): LocalFinancials {
  if (remap.size === 0) return d;
  const to = (id: string | undefined) => (id ? remap.get(id) : undefined);
  return {
    ...d,
    transactions: (d.transactions ?? []).map((t) => { const k = to(t.cardId); return k ? { ...t, cardId: k.id, cardLabel: k.label } : t; }),
    trackedBalances: (d.trackedBalances ?? []).map((b) => { const k = to(b.cardId); return k ? { ...b, cardId: k.id } : b; }),
  };
}

/**
 * A bill paid with a dropped card, pointed at the kept one. Run on the merged list, after the rule has judged which side
 * changed what, so the remap is never taken for an edit; no edit time is stamped.
 */
function remapBillCards(bills: StoredRecurring[], remap: Map<string, StoredCard>): StoredRecurring[] {
  return bills.map((r) => { const k = r.cardId ? remap.get(r.cardId) : undefined; return k ? { ...r, cardId: k.id, cardLabel: k.label } : r; });
}

/**
 * Session 6 (owner): tracked balances on a card that absorbed a duplicate
 * collapse with it. After the card remap, the live balances on such a card
 * (from both sides) become one: the lower id, and the content the existing
 * rule picks (the later re-anchor, then the later check-in). Balances on a
 * card that didn't collapse are left alone. Returns each collapsed id (kept
 * or dropped) -> the one record that replaces it.
 */
function collapseCardBalances(
  local: LocalFinancials, server: LocalFinancials, remap: Map<string, StoredCard>,
  deletedKeys: DeletedKeys | undefined, revivedKeys: RevivedKeys | undefined,
): Map<string, TrackedBalance> {
  const absorbing = new Set([...remap.values()].map((c) => c.id));
  const gone = deletedKeySet(deletedKeys?.trackedBalances, revivedKeys?.trackedBalances);
  const groups = new Map<string, TrackedBalance[]>();
  for (const b of [...(local.trackedBalances ?? []), ...(server.trackedBalances ?? [])]) {
    if (b.paymentMethod !== "card" || !b.cardId || !absorbing.has(b.cardId) || gone.has(b.id)) continue;
    groups.set(b.cardId, [...(groups.get(b.cardId) ?? []), b]);
  }
  const out = new Map<string, TrackedBalance>();
  for (const members of groups.values()) {
    const ids = [...new Set(members.map((b) => b.id))].sort();
    if (ids.length < 2) continue;
    const merged = { ...members.reduce(pickTrackedBalance), id: ids[0] };
    for (const id of ids) out.set(id, merged);
  }
  return out;
}

/** Where savings are kept (lib/keptIn.ts) follows a collapsed balance to the one kept. After the merge, so it's never taken for an edit. */
function remapKeptIn(d: LocalFinancials, collapsed: Map<string, TrackedBalance> | null): LocalFinancials {
  const to = (id: string | null | undefined) => (id ? collapsed?.get(id)?.id : undefined);
  if (!to(d.safetyNetKeptIn) && !(d.goals ?? []).some((g) => to(g.keptIn))) return d;
  return {
    ...d,
    ...(to(d.safetyNetKeptIn) ? { safetyNetKeptIn: to(d.safetyNetKeptIn) } : {}),
    goals: d.goals.map((g) => (to(g.keptIn) ? { ...g, keptIn: to(g.keptIn) } : g)),
  };
}

/** One side's balances and close records, with each collapsed balance replaced by the one kept. */
function remapBalanceRefs(d: LocalFinancials, collapsed: Map<string, TrackedBalance>): LocalFinancials {
  if (collapsed.size === 0) return d;
  const balances: TrackedBalance[] = [];
  for (const b of d.trackedBalances ?? []) {
    const k = collapsed.get(b.id) ?? b;
    if (!balances.some((x) => x.id === k.id)) balances.push(k);
  }
  return {
    ...d,
    trackedBalances: balances,
    periodCloses: (d.periodCloses ?? []).map((c) => (c.accounts.some((a) => collapsed.has(a.trackedBalanceId))
      ? { ...c, accounts: c.accounts.map((a) => (collapsed.has(a.trackedBalanceId) ? { ...a, trackedBalanceId: collapsed.get(a.trackedBalanceId)!.id } : a)) }
      : c)),
  };
}

/**
 * The fingerprint rule for one keyed list (plan H 5b). Per key: the same on
 * both sides -> that; only one side differs from what this device last saw on
 * the server -> that side, with no clock compared; both differ (or there is
 * no record of the last sync for that key) -> the later edit time, a tie to
 * the content tie-break, and the winner reported. A key on one side only is
 * kept (union). Deletions are filtered out before this runs.
 */
function mergeBySeen<T>(
  local: T[], server: T[], keyOf: (t: T) => string, seen: Record<string, string> | undefined, stampOf: (t: T) => string | undefined,
): { items: T[]; clashed: { winner: T; local: T; server: T; later: boolean; key: string }[] } {
  const serverBy = new Map(server.map((s) => [keyOf(s), s]));
  const localKeys = new Set(local.map(keyOf));
  const items: T[] = [];
  const clashed: { winner: T; local: T; server: T; later: boolean; key: string }[] = [];
  for (const l of local) {
    const k = keyOf(l);
    const s = serverBy.get(k);
    if (s === undefined) { items.push(l); continue; }
    const fl = fingerprint(l), fs = fingerprint(s);
    if (fl === fs) { items.push(l); continue; }
    const base = seen?.[k];
    if (base !== undefined && fl === base) { items.push(s); continue; } // only the server changed
    if (base !== undefined && fs === base) { items.push(l); continue; } // only this device changed
    const tl = instant(stampOf(l)), ts = instant(stampOf(s));
    const winner = tl !== ts ? (tl > ts ? l : s) : tieBreak(l, s);
    items.push(winner);
    clashed.push({ winner, local: l, server: s, later: tl !== ts, key: k }); // the kept one's time is later, or only it has one
  }
  for (const s of server) if (!localKeys.has(keyOf(s))) items.push(s);
  return { items, clashed };
}

/** A setting's value as the notice names it. */
/**
 * What this device's record of its last sync says of a setting. One written before ESSA had year plans has none for it, and
 * there was none then: read as such, so the other device's first plan is a one-sided change and not a clash.
 */
function seenSetting(seen: Record<string, string> | undefined, key: SettingKey): string | undefined {
  return seen?.[key] ?? (seen && key === "yearPlan" ? fingerprint({}) : undefined);
}

function settingShown(d: LocalFinancials, key: SettingKey): unknown {
  switch (key) {
    case "income": return d.income;
    case "lbpRate": return d.lbpRate;
    case "payday": return d.cycleStartDay ?? 1;
    case "efTarget": return d.emergencyFundTargetMonths;
    case "earlySalary": return (d.salaryArrivals ?? []).map((a) => a.day).sort();
    case "yearPlan": return fingerprint(d.yearPlan ?? null); // the record says that it changed, not what the plan holds
    case "budget": return d.budgetRule === "custom"
      ? { rule: "custom", needs: d.budgetCustomNeeds, wants: d.budgetCustomWants }
      : { rule: d.budgetRule ?? "50-30-20" };
  }
}

/** The settings, each one key, under the same rule; edit times from settingsUpdatedAt. */
function mergeSettingsBySeen(local: LocalFinancials, server: LocalFinancials, seen: Record<string, string> | undefined) {
  const patch: Record<string, unknown> = {};
  const stamps: Partial<Record<SettingKey, string>> = { ...(local.settingsUpdatedAt ?? {}) };
  const settled: Settled[] = [];
  for (const key of SETTING_KEYS) {
    const lv = settingValue(local, key), sv = settingValue(server, key);
    const fl = fingerprint(lv), fs = fingerprint(sv);
    let from: LocalFinancials = local;
    if (fl !== fs) {
      const base = seenSetting(seen, key);
      if (base !== undefined && fl === base) from = server;
      else if (base !== undefined && fs === base) from = local;
      else {
        const tl = instant(local.settingsUpdatedAt?.[key]), ts = instant(server.settingsUpdatedAt?.[key]);
        from = tl !== ts ? (tl > ts ? local : server) : (tieBreak(lv, sv) === lv ? local : server);
        const other = from === local ? server : local;
        // Named only when the two values a person sees differ: both devices
        // healing one split alike, or one rate stamped at two times, is no news.
        const kept = settingShown(from, key), was = settingShown(other, key);
        if (stableStringify(kept) !== stableStringify(was)) {
          settled.push({ clash: { kind: "setting", setting: key, kept, other: was }, key, kept: from === local ? fl : fs, other: from === local ? fs : fl });
        }
      }
    }
    for (const f of SETTING_FIELDS[key]) patch[f] = from[f];
    const stamp = from.settingsUpdatedAt?.[key];
    if (stamp) stamps[key] = stamp; else delete stamps[key];
  }
  return { patch: patch as Partial<LocalFinancials>, settingsUpdatedAt: stamps, settled };
}

/** Each merged item carries the earliest `field` any copy of it holds (a once-only stamp); with `applies`, only the items it accepts. */
function keepEarliest<T extends { id: string }, K extends keyof T>(merged: T[], copies: T[], field: K, applies: (m: T) => boolean = () => true): T[] {
  const earliest = new Map<string, T[K]>();
  for (const c of copies) {
    const v = c[field];
    if (v && (!earliest.has(c.id) || v < earliest.get(c.id)!)) earliest.set(c.id, v);
  }
  return merged.map((m) => (earliest.has(m.id) && applies(m) ? { ...m, [field]: earliest.get(m.id) } : m));
}

const byYm = <T extends { ym: string }>(xs: T[]) => [...xs].sort((a, b) => (a.ym < b.ym ? -1 : a.ym > b.ym ? 1 : 0));

/**
 * TODO 152, PR B3b (owner, 2026-12-03, addition 2): a month's mark (`leftOut`, the entries its stored net worth left out)
 * kept through a device on an older build. Such a build rewrites this month as { ym, value, at }, whole, and its row can be
 * the one picked; the mark would be gone for good once the month ends. An updated build always writes the key ([] when
 * nothing is left out), so a picked row without it takes the other side's list when that list isn't empty. It only adds:
 * an empty list carries nothing (a clear stays a clear), a gap (no figure) takes nothing (the gap wins), and two rows
 * without the key stay exactly as they are.
 */
type MonthRow = LocalFinancials["netWorthHistory"][number];
function keepMarks(merged: MonthRow[], local: MonthRow[] | undefined, server: MonthRow[] | undefined): MonthRow[] {
  const marked = new Map<string, string[]>();
  for (const r of [...(local ?? []), ...(server ?? [])]) if (Array.isArray(r.leftOut) && r.leftOut.length > 0) marked.set(r.ym, r.leftOut);
  if (marked.size === 0) return merged;
  return merged.map((r) => (r.leftOut === undefined && r.value !== null && marked.has(r.ym) ? { ...r, leftOut: marked.get(r.ym)! } : r));
}

/**
 * Plan H 5b: everything the fingerprint rule covers, merged under it. Only
 * called with a record of this device's last sync; without one (the first
 * merge after the update) the merge stays exactly today's.
 */
function mergeUnderRule(local: LocalFinancials, server: LocalFinancials, deletedKeys: DeletedKeys | undefined, revivedKeys: RevivedKeys | undefined, seen: SeenMap, mergedAt: string) {
  const settled: Settled[] = [];
  const s = (k: SeenKind) => seen.kinds[k];
  const stamp = (t: { updatedAt?: string }) => t.updatedAt;
  type Clashed<T> = { clashed: { winner: T; local: T; server: T; later: boolean; key: string }[] };
  const settle = <T>(r: Clashed<T>, clashOf: (c: Clashed<T>["clashed"][number]) => MergeClash) =>
    r.clashed.forEach((c) => settled.push({ clash: clashOf(c), key: c.key, kept: fingerprint(c.winner), other: fingerprint(c.winner === c.local ? c.server : c.local) }));
  const named = <T extends { name: string }>(kind: "goal" | "debt" | "recurring" | "wishlist" | "trip", r: Clashed<T>) =>
    settle(r, (c) => ({ kind, name: c.winner.name, later: c.later }));
  const live = <T>(xs: T[] | undefined, keyOf: (t: T) => string, c: keyof DeletedKeys) => {
    const gone = deletedKeySet(deletedKeys?.[c], revivedKeys?.[c]);
    return (xs ?? []).filter((x) => !gone.has(keyOf(x)));
  };

  const goals = mergeBySeen(local.goals ?? [], server.goals ?? [], (g) => g.id, s("goals"), stamp);
  named("goal", goals);
  // A goal's achievedAt is stamped once and never cleared by a merge: the
  // earliest either side holds stays. A person does clear one: the edit sheet,
  // when a save leaves the goal below its target (LB2, session 45). That clear
  // is an edit and wins like one: when only one side changed the goal since
  // the last sync and the copy taken has no achievedAt, it stays cleared. In a
  // clash the earliest stays, as a clear can't be told from a stamp the winner
  // never saw (a contribution stamps achievedAt without stamping an edit).
  // A debt's paidOffBeforeLedger (DI-01, session 30: the payoff date of a debt
  // paid before the ledger) is kept the same way, always: no screen clears it.
  const goalClashed = new Set(goals.clashed.map((c) => c.key));
  const goalsOut = keepEarliest(goals.items, [...(local.goals ?? []), ...(server.goals ?? [])], "achievedAt", (g) => goalClashed.has(g.id) || !!g.achievedAt);

  const debts = mergeBySeen(local.debts ?? [], server.debts ?? [], (d) => d.id, s("debts"), stamp); named("debt", debts);
  const debtsOut = keepEarliest(debts.items, [...(local.debts ?? []), ...(server.debts ?? [])], "paidOffBeforeLedger");
  const recurring = mergeBySeen(local.recurring ?? [], server.recurring ?? [], (r) => r.id, s("recurring"), stamp); named("recurring", recurring);
  const assets = mergeBySeen(local.assets ?? [], server.assets ?? [], (a) => a.id, s("assets"), stamp);
  // E3: the two figures, when both are figures in the one currency and they differ (the kept one, then the other device's).
  settle(assets, (c) => {
    const other = c.winner === c.local ? c.server : c.local;
    const figures = typeof c.winner.value === "number" && typeof other.value === "number" && c.winner.value !== other.value && c.winner.currency === other.currency
      ? { kept: c.winner.value, other: other.value, currency: c.winner.currency } : {};
    return { kind: "asset", name: c.winner.name, later: c.later, ...figures };
  });
  const wishlist = mergeBySeen(live(local.wishlist, (w) => w.id, "wishlist"), live(server.wishlist, (w) => w.id, "wishlist"), (w) => w.id, s("wishlist"), stamp); named("wishlist", wishlist);
  // Travel slice 2 (merged in session 19, 15d791f): trips, as the wishlist.
  const trips = mergeBySeen(live(local.trips, (t) => t.id, "trips"), live(server.trips, (t) => t.id, "trips"), (t) => t.id, s("trips"), stamp); named("trip", trips);
  // Foreign cash, model 2 (merged in session 19, 15d791f): the sheets' entries, as trips; named by their description.
  const foreignEntries = mergeBySeen(live(local.foreignEntries, (e) => e.id, "foreignEntries"), live(server.foreignEntries, (e) => e.id, "foreignEntries"), (e) => e.id, s("foreignEntries"), stamp);
  settle(foreignEntries, (c) => ({ kind: "foreignEntry", name: c.winner.description, later: c.later }));
  // Money you lent (docs/plans/money-lent.md): as trips; named by the person.
  const moneyLent = mergeBySeen(live(local.moneyLent, (l) => l.id, "moneyLent"), live(server.moneyLent, (l) => l.id, "moneyLent"), (l) => l.id, s("moneyLent"), stamp);
  settle(moneyLent, (c) => ({ kind: "lent", name: c.winner.person, later: c.later }));
  const categories = mergeBySeen(live(local.customCategories, (c) => c.value, "customCategories"), live(server.customCategories, (c) => c.value, "customCategories"), (c) => c.value, s("customCategories"), stamp);
  settle(categories, (c) => ({ kind: "category", name: c.winner.label, later: c.later }));
  const rules = mergeBySeen(live(local.categoryRules, (r) => r.id, "categoryRules"), live(server.categoryRules, (r) => r.id, "categoryRules"), (r) => r.id, s("categoryRules"), stamp);
  settle(rules, (c) => ({ kind: "rule", name: c.winner.keyword, later: c.later }));

  const settings = mergeSettingsBySeen(local, server, s("settings"));
  settled.push(...settings.settled);

  const at = (e: { at?: string }) => e.at;
  const hist = <T extends { ym: string; at?: string }>(l: T[] | undefined, sv: T[] | undefined, k: SeenKind) =>
    byYm(mergeBySeen(l ?? [], sv ?? [], (e) => e.ym, s(k), at).items);

  return {
    data: {
      ...settings.patch,
      // Always written: a kept value with no edit time must clear this device's, or
      // its stale time would ride along on the merged copy and win the next clash.
      settingsUpdatedAt: Object.keys(settings.settingsUpdatedAt).length ? settings.settingsUpdatedAt : undefined,
      goals: goalsOut, debts: debtsOut, recurring: recurring.items, assets: assets.items,
      wishlist: wishlist.items, customCategories: categories.items, categoryRules: rules.items,
      ...(local.trips || server.trips ? { trips: trips.items } : {}),
      ...(local.foreignEntries || server.foreignEntries ? { foreignEntries: foreignEntries.items } : {}),
      ...(local.moneyLent || server.moneyLent ? { moneyLent: moneyLent.items } : {}),
      incomeHistory: hist(local.incomeHistory, server.incomeHistory, "incomeHistory"),
      lbpRateHistory: hist(local.lbpRateHistory, server.lbpRateHistory, "lbpRateHistory"),
      // Plan J (merged in session 23, bafa688): the rate log merges by its day under the fingerprint rule, a two-sided clash on one day
      // to the later edit (`at`). Written only when a copy has a log, as trips are.
      ...(local.lbpRateLog || server.lbpRateLog ? { lbpRateLog: mergeBySeen(local.lbpRateLog ?? [], server.lbpRateLog ?? [], (e) => e.from, s("lbpRateLog"), at).items.sort((a, b) => a.from.localeCompare(b.from)) } : {}),
      budgetRuleHistory: hist(local.budgetRuleHistory, server.budgetRuleHistory, "budgetRuleHistory"),
      netWorthHistory: keepMarks(hist(local.netWorthHistory, server.netWorthHistory, "netWorthHistory"), local.netWorthHistory, server.netWorthHistory),
    } as Partial<LocalFinancials>,
    clashes: settled.map((x) => x.clash),
    records: settled.map((x): ClashRecord => ({
      ...x.clash, key: x.key, at: mergedAt,
      id: fingerprint({ kind: x.clash.kind, key: x.key, kept: x.kept, other: x.other }),
    })),
  };
}

/**
 * `seen` (plan H 5b): this device's fingerprints of the server's copy at its
 * last sync. Given, the goals, debts, recurring items, assets, settings,
 * histories, wishlist, categories and rules merge under the fingerprint rule.
 * Absent (null or undefined: no sync recorded since the update), the merge is
 * exactly what it was before.
 */
/**
 * Every top-level field this code knows. Travel slice 0 (owner, session 14):
 * a field missing here was written by newer code. This code never edits
 * one, so its own copy can only be an older one, or none: the merged copy
 * takes the server's. `satisfies` makes a new field fail to compile until
 * it's listed here.
 */
const KNOWN_FIELDS = {
  schemaVersion: true, userName: true, income: true, lbpRate: true, emergencyFundTargetMonths: true,
  emergencyFundBalance: true, emergencyFundOpeningBalance: true, transactions: true, goals: true, debts: true,
  recurring: true, cards: true, assets: true, trackedBalances: true, netWorthHistory: true, incomeHistory: true,
  lbpRateHistory: true, budgetRuleHistory: true, lbpRateUpdatedAt: true, settingsUpdatedAt: true, cycleStartDay: true,
  cycleStartDayChangedAt: true, paydayLog: true, budgetRule: true, budgetCustomNeeds: true, budgetSplitHealedAt: true,
  budgetSplitHealedFrom: true, budgetCustomWants: true, customCategories: true, categoryRules: true, wishlist: true,
  recurringModelNoticeSeen: true, syncChoice: true, periodCloses: true, deletedKeys: true, resetAt: true,
  revivedKeys: true, clashRecords: true, transactionClashRecords: true, balanceClashRecords: true, correctionClashRecords: true, trips: true, foreignEntries: true, moneyLent: true, recentlyDeleted: true,
  lbpRateLog: true, salaryIntoBalanceId: true, safetyNetKeptIn: true, salaryArrivals: true, freedMoneyTo: true, billHintsSetAside: true, plannedCategories: true, yearPlan: true,
  // Phase 9-N, phase 1: this device's copy for now (rates.LBP is rebuilt from the merged LBP fields at the next
  // migration; the list is rebuilt from the merged rows). Phase 4 adds their own merge before a currency can be added.
  currencies: true, rates: true,
} as const satisfies Record<keyof LocalFinancials, true>;

/**
 * Session 62: "Not a bill" (`billHintsSetAside`), one record under the fingerprint rule. A side whose list still has
 * the fingerprint this device last synced didn't change it, so the other side's is taken (an Undo after a sync
 * holds); when both changed it, or there is no record of the last sync, the union (no setting-aside lost). Absent
 * from both copies, it stays absent.
 */
function mergeBillHintsSetAside(local: LocalFinancials, server: LocalFinancials, seen?: SeenMap | null): Pick<LocalFinancials, "billHintsSetAside"> {
  const l = local.billHintsSetAside, s = server.billHintsSetAside;
  if (l === undefined && s === undefined) return {};
  const tidy = (xs: readonly string[] | undefined) => [...new Set(xs ?? [])].sort();
  const base = seen?.kinds.billHintsSetAside?.list;
  if (base !== undefined) {
    if (fingerprint(tidy(l)) === base) return { billHintsSetAside: tidy(s) };
    if (fingerprint(tidy(s)) === base) return { billHintsSetAside: tidy(l) };
  }
  return { billHintsSetAside: tidy([...(l ?? []), ...(s ?? [])]) };
}

/**
 * Plan D: the planned categories (`plannedCategories`), one record under the fingerprint rule, as "Not a bill" above:
 * a side whose list still has the fingerprint this device last synced didn't change it, so the other side's is taken
 * (an unmarking after a sync holds); when both changed it, or there is no record of the last sync, the union. Absent
 * from both copies, it stays absent.
 */
function mergePlannedCategories(local: LocalFinancials, server: LocalFinancials, seen?: SeenMap | null): Pick<LocalFinancials, "plannedCategories"> {
  const l = local.plannedCategories, s = server.plannedCategories;
  if (l === undefined && s === undefined) return {};
  const tidy = (xs: readonly string[] | undefined) => [...new Set(xs ?? [])].sort();
  const base = seen?.kinds.plannedCategories?.list;
  if (base !== undefined) {
    if (fingerprint(tidy(l)) === base) return { plannedCategories: tidy(s) };
    if (fingerprint(tidy(s)) === base) return { plannedCategories: tidy(l) };
  }
  return { plannedCategories: tidy([...(l ?? []), ...(s ?? [])]) };
}

/** The top-level fields of a copy that this code doesn't know (travel slice 0). */
export function unknownFieldsOf(d: LocalFinancials): Record<string, unknown> {
  return Object.fromEntries(Object.entries(d).filter(([k]) => !(k in KNOWN_FIELDS)));
}

export function mergeFinancials(localIn: LocalFinancials, serverIn: LocalFinancials, now: Date = new Date(), seen?: SeenMap | null): MergeFinancialsResult {
  const at = now.toISOString();
  const deletedKeys = mergeDeletedKeys(localIn.deletedKeys, serverIn.deletedKeys);
  // Session 12, item 2: what this device changed since its last sync survives a new reset.
  const resetHere = newReset(localIn, serverIn);
  const revivedBoth = mergeRevivedKeys(localIn.revivedKeys, serverIn.revivedKeys);
  const revivedKeys = resetHere && seen ? reviveChangedSinceSync(localIn, serverIn, resetHere, seen, revivedBoth) : revivedBoth;
  const local0 = withoutDeleted(localIn, deletedKeys, revivedKeys);
  const server0 = withoutDeleted(serverIn, deletedKeys, revivedKeys);
  // Plan H 5c: with a record of the last sync, cards merge. Duplicates (same
  // type and last four) collapse first, and BOTH sides' references are
  // remapped before anything else merges, so a remap is never taken for an
  // edit. Without a record, cards stay this device's, as before.
  const cards = seen ? collapseCards([...(local0.cards ?? []), ...(server0.cards ?? [])]) : null;
  const local1 = cards ? remapCardRefs(local0, cards.remap) : local0;
  const server1 = cards ? remapCardRefs(server0, cards.remap) : server0;
  // Session 6: tracked balances on a card that absorbed another collapse with
  // it, again on both sides before anything merges.
  const balances = cards ? collapseCardBalances(local1, server1, cards.remap, deletedKeys, revivedKeys) : null;
  const local = balances ? remapBalanceRefs(local1, balances) : local1;
  const server = balances ? remapBalanceRefs(server1, balances) : server1;
  const { closes, replaced } = mergeCloses(local.periodCloses ?? [], server.periodCloses ?? [], at);
  const localU = applyMergedUndos(local, closes);
  const serverU = applyMergedUndos(server, closes);
  // Item 7 (owner, session 8): with a record of transactions at the last sync,
  // transactions merge under the fingerprint rule. Which side changed is
  // judged on each side's copy before the card remap (`local0`/`server0`).
  const txSeen = seen?.kinds.transactions;
  const byId = (d: LocalFinancials) => new Map((d.transactions ?? []).map((t) => [t.id, t]));
  const txRule = txSeen ? { seen: txSeen, fingerprint: transactionFingerprint, beforeLocal: byId(local0), beforeServer: byId(server0) } : undefined;
  const transactions = mergeTransactions(localU.transactions ?? [], serverU.transactions ?? [], revivedKeys?.transactions, txRule);
  // Each two-sided conflict, as a clash record, the same from either side.
  const localTx = byId(localU), serverTx = byId(serverU);
  const txRecords: ClashRecord[] = txRule ? transactions.conflicts.map((winner) => {
    const l = localTx.get(winner.id)!, s = serverTx.get(winner.id)!;
    const loser = stableStringify(winner) === stableStringify(l) ? s : l;
    const clash: MergeClash = { kind: "transaction", name: winner.description, kept: winner.amount, other: loser.amount, how: howSettled(winner, loser), keptCurrency: winner.currency, otherCurrency: loser.currency };
    return { ...clash, key: winner.id, at, id: fingerprint({ kind: "transaction", key: winner.id, kept: transactionFingerprint(winner), other: transactionFingerprint(loser) }) };
  }) : [];
  // The other device's one-sided changes inside a closed (not reopened)
  // cycle (owner, sessions 8-9): its edits, its adds, and its deletes (named
  // from this device's copy: a purged one is scrubbed). With a record only,
  // like the rule; a first merge is today's merge.
  const inClosed = (kind: ClosedEdit["kind"], t: StoredTransaction): ClosedEdit[] => {
    const c = closeInForceOn(closes, t.date);
    return c ? [{ kind, description: t.description, amount: t.amount, currency: t.currency, cycleLabel: closeLabelLong(c) }] : [];
  };
  const closedEdits: ClosedEdit[] = txRule ? [
    ...transactions.oneSidedFromServer.flatMap((t) => inClosed("changed", t)),
    ...transactions.addedRows.filter((t) => t.deletedAt == null && t.purgedAt == null).flatMap((t) => inClosed("added", t)),
    ...transactions.deletedRows.flatMap((d) => inClosed("deleted", d.local)),
  ] : [];
  const liveLocally = new Set((local.periodCloses ?? []).filter((c) => !c.reopenedAt).map(closeKey));
  const ruled = seen ? mergeUnderRule(local, server, deletedKeys, revivedKeys, seen, at) : null;
  // Session 11, item 2: the settings a newer reset takes are the reset's, so
  // no clash over them is named (the reset's own sentence tells it).
  // Session 11-12, item 2: a new reset settles every setting itself (withResetSettings), so the rule's setting clashes aren't named.
  const notReset = <T extends MergeClash>(c: T) => !(resetHere && c.kind === "setting");
  // Plan H 5d (session 6): records from both copies and this merge, pruned by age.
  // Written even when empty, so an emptied list replaces this device's copy.
  const clashRecords = mergeClashRecords(local.clashRecords, server.clashRecords, (ruled?.records ?? []).filter(notReset), now);
  // Item 7: transactions' records apart, where older code doesn't look.
  const transactionClashRecords = mergeClashRecords(local.transactionClashRecords, server.transactionClashRecords, txRecords, now);
  // Session 38 (approved, session 39): tracked balances both devices checked in, apart again (older code words every clashRecords entry).
  const balanceSettled = seen?.kinds.trackedBalances ? balancesBothChanged(localU.trackedBalances ?? [], serverU.trackedBalances ?? [], seen.kinds.trackedBalances, deletedKeys, revivedKeys) : [];
  const balanceClashRecords = mergeClashRecords(local.balanceClashRecords, server.balanceClashRecords, balanceSettled.map((x): ClashRecord => ({
    ...x.clash, key: x.key, at, id: fingerprint({ kind: x.clash.kind, key: x.key, kept: x.kept, other: x.other }),
  })), now);
  // The reset this copy carries: the server's when it has one (a new reset is taken), else this device's. No clocks.
  const resetAt = serverIn.resetAt ?? localIn.resetAt;
  const recentlyDeleted = mergeRecentlyDeleted(localIn, serverIn, deletedKeys, revivedKeys, now);
  const merged: LocalFinancials = {
    ...local,
    // Travel slice 0: what newer code wrote, kept rather than dropped.
    ...unknownFieldsOf(serverIn),
    transactions: transactions.transactions,
    trackedBalances: mergeTrackedBalances(localU.trackedBalances ?? [], serverU.trackedBalances ?? [], deletedKeys?.trackedBalances ?? [], revivedKeys?.trackedBalances, {
      local: localIn.revivedKeys?.trackedBalances, server: serverIn.revivedKeys?.trackedBalances, seen: seen?.kinds.trackedBalances,
    }),
    wishlist: mergeByKey(local.wishlist ?? [], server.wishlist ?? [], (w) => w.id, deletedKeys?.wishlist, revivedKeys?.wishlist),
    // Written only when a copy has trips, so a merge of two copies without any adds no empty list (the fetch compares fields).
    ...(local.trips || server.trips ? { trips: mergeByKey(local.trips ?? [], server.trips ?? [], (t) => t.id, deletedKeys?.trips, revivedKeys?.trips) } : {}),
    // Foreign cash, model 2: likewise for the sheets' entries.
    ...(local.foreignEntries || server.foreignEntries ? { foreignEntries: mergeByKey(local.foreignEntries ?? [], server.foreignEntries ?? [], (e) => e.id, deletedKeys?.foreignEntries, revivedKeys?.foreignEntries) } : {}),
    // Money you lent: likewise.
    ...(local.moneyLent || server.moneyLent ? { moneyLent: mergeByKey(local.moneyLent ?? [], server.moneyLent ?? [], (l) => l.id, deletedKeys?.moneyLent, revivedKeys?.moneyLent) } : {}),
    // What was deleted in the last 30 days, from both devices (docs/plans/four-from-the-audit.md, 4).
    ...(recentlyDeleted || local.recentlyDeleted ? { recentlyDeleted } : {}),
    customCategories: mergeByKey(local.customCategories ?? [], server.customCategories ?? [], (c) => c.value, deletedKeys?.customCategories, revivedKeys?.customCategories),
    categoryRules: mergeByKey(local.categoryRules ?? [], server.categoryRules ?? [], (r) => r.id, deletedKeys?.categoryRules, revivedKeys?.categoryRules),
    periodCloses: closes,
    ...(deletedKeys ? { deletedKeys } : {}),
    ...(revivedKeys ? { revivedKeys } : {}),
    ...(ruled ? ruled.data : {}),
    // Without a record of the last sync this device's settings stay; the only year plan there is isn't dropped for none.
    ...(!seen && !local.yearPlan && server.yearPlan ? {
      yearPlan: server.yearPlan, settingsUpdatedAt: { ...(local.settingsUpdatedAt ?? {}), ...(server.settingsUpdatedAt?.yearPlan ? { yearPlan: server.settingsUpdatedAt.yearPlan } : {}) },
    } : {}),
    ...(cards && ruled?.data.recurring ? { recurring: remapBillCards(ruled.data.recurring, cards.remap) } : {}),
    ...(cards ? { cards: cards.cards } : {}),
    ...mergeBillHintsSetAside(localIn, serverIn, seen),
    ...mergePlannedCategories(localIn, serverIn, seen),
    ...mergeCurrencyBook(localIn, serverIn),
    clashRecords: clashRecords.length ? clashRecords : undefined,
    transactionClashRecords: transactionClashRecords.length ? transactionClashRecords : undefined,
    balanceClashRecords: balanceClashRecords.length ? balanceClashRecords : undefined,
    ...(resetAt ? { resetAt } : {}),
  };
  const settledData = remapKeptIn(resetHere ? withResetSettings(merged, localIn, serverIn, seen) : merged, balances);
  // Phase 2.8.5d (owner-approved, session 42): two devices' corrections to one
  // account. The later statement stays and the other side's are soft-deleted;
  // a correction crossing a movement, or a period close's row, is reported only
  // (lib/concurrentCorrections.ts). Judged on the copies the transaction merge
  // took (localU/serverU): a row one of them lacks was made since they last
  // met. With or without a record of the last sync: the rule needs none.
  const txIds = (d: LocalFinancials) => new Set((d.transactions ?? []).map((t) => t.id));
  const corrections = settleConcurrentCorrections(settledData, txIds(localU), txIds(serverU), at);
  const correctionClashRecords = mergeClashRecords(local.correctionClashRecords, server.correctionClashRecords, corrections.clashes.map((c): ClashRecord => ({ ...c, at })), now);
  const data: LocalFinancials = { ...corrections.data, correctionClashRecords: correctionClashRecords.length ? correctionClashRecords : undefined };
  return {
    data,
    clashes: [...(ruled?.clashes ?? []).filter(notReset), ...balanceSettled.map((x) => x.clash), ...corrections.clashes.map(({ id: _id, ...c }) => c)],
    transactions,
    localTransactions: localU.transactions,
    serverTransactions: serverU.transactions,
    supersededFromLocal: [...replaced.filter((r) => liveLocally.has(closeKey(r.superseded))), ...supersededElsewhere(liveLocally, closes, replaced)],
    closesUndoneElsewhere: undoneElsewhere(liveLocally, new Set((local.periodCloses ?? []).map(closeKey)), closes, replaced),
    closedEdits,
    resetElsewhere: resetClearedHere(localIn, serverIn, data),
  };
}
