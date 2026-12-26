"use client";

// Whether what this device holds is backed up, for the line at the foot of My Finances (docs/plans/backup-label-true.md).
import { useEffect, useState } from "react";
import { isFromNewerVersion, type LocalFinancials } from "../lib/localData";
import { isBehind } from "../lib/signOutBackup";
import type { BackupState } from "../lib/backupLabel";

/**
 * `owed` is a change made since the last upload that landed. With none, the copy is compared with the record of the last
 * sync, which also finds a change left unsent before a reload. `syncs` goes up when that record is written without an
 * upload. `shown` is false while no screen reads the answer, so the comparison (the whole account) isn't made.
 */
export function useBackupState({ userId, data, on, stopped, owed, syncs, shown }: {
  userId: string | null; data: LocalFinancials | null; on: boolean; stopped: boolean; owed: boolean; syncs: number; shown: boolean;
}): BackupState {
  const [found, setFound] = useState<{ data: LocalFinancials; behind: boolean } | null>(null);
  useEffect(() => {
    if (!shown || !on || stopped || owed || !userId || !data) return;
    let live = true;
    const say = (behind: boolean) => { if (live) setFound({ data, behind }); };
    // isBehind answers no for a copy from newer code, which is never uploaded; that isn't a backup.
    if (isFromNewerVersion(data)) say(true);
    else isBehind(userId, data).then(say, () => say(true));
    return () => { live = false; };
  }, [userId, data, on, stopped, owed, syncs, shown]);
  if (!on) return "off";
  if (stopped) return "stopped";
  if (owed) return "waiting";
  if (!found || found.data !== data) return "checking";
  return found.behind ? "waiting" : "done";
}
