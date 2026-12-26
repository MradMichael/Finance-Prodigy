// The line at the foot of My Finances: where the data is, and whether it's backed up (docs/plans/backup-label-true.md).
// The wording is a draft for the owner's word.

/** With backup on: "done" only when nothing on this device is missing from its last backup. */
export type BackupState = "off" | "checking" | "done" | "waiting" | "stopped";

const AFTER: Record<BackupState, string> = {
  off: "",
  checking: "",
  done: " · backed up to ESSA's server",
  waiting: " · not backed up yet",
  stopped: " · backup has stopped on this device",
};

export const backupLine = (state: BackupState): string => "Saved in your browser" + AFTER[state];
