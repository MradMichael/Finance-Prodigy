// ERR-04 (owner-approved, session 23): what's said when the data saved in this browser can't be opened
// (a record that won't decrypt). The dashboard's failed-load panel and Profile both say it.
import { isDataUnreadable } from "./localData";
import { later } from "./words";

export const LOAD_FAILED = later("ESSA couldn't open the data saved in this browser.");
export const LOAD_FAILED_NEXT = later("Nothing has been deleted. If reloading doesn't help, you can restore an exported file or sign out from Profile.");

// docs/plans/unreadable-data.md: the data opens, but something in it can't be read.
export const DATA_NOT_READ = later("ESSA opened your saved data but couldn't read part of it.");
export const DATA_NOT_READ_NEXT = later("Nothing has been deleted, and ESSA won't save over it. Reload first: an update may fix it. If it doesn't, Profile lets you download the original, restore your backup or import an exported file.");
export const DOWNLOAD_ORIGINAL = later("Download the original");
export const DOWNLOAD_ORIGINAL_NOTE = later("The file holds everything as it was saved, entries you deleted included.");
/** A kept copy whose password was right, but whose data still can't be read. */
export const KEPT_COPY_NOT_READ = later("This copy opened, but ESSA couldn't read part of it. It's still kept here: try again after ESSA updates.");

/** What a failed load says. `original`: the saved data opens, so it can be downloaded as it is. */
export type LoadFailure = { title: string; next: string; original: boolean };
export function loadFailure(err: unknown): LoadFailure {
  return isDataUnreadable(err)
    ? { title: DATA_NOT_READ, next: DATA_NOT_READ_NEXT, original: true }
    : { title: LOAD_FAILED, next: LOAD_FAILED_NEXT, original: false };
}
