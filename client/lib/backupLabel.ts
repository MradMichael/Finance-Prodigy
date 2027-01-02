// The line at the foot of My Finances: where the data is, and whether it's backed up (docs/plans/backup-label-true.md).
// The wording is a draft for the owner's word.
import { t } from "./words";

/** With backup on: "done" only when nothing on this device is missing from its last backup. */
export type BackupState = "off" | "checking" | "done" | "waiting" | "stopped";

export const backupLine = (state: BackupState): string =>
  state === "done" ? t("Saved in your browser · backed up to ESSA's server")
    : state === "waiting" ? t("Saved in your browser · not backed up yet")
      : state === "stopped" ? t("Saved in your browser · backup has stopped on this device")
        : t("Saved in your browser");
