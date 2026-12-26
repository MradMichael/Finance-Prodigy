// The date of an export file, for the question before an import (docs/plans/import-file-date.md). The file doesn't say when
// it was saved, and the phone's own date for it is when it was last copied, so ESSA gives the newest change recorded in it.

const STAMPS = ["updatedAt", "createdAt", "deletedAt", "closedAt"];
const isRecord = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/** The newest change in the file as an ISO time, or null when it holds none. A time still to come isn't believed. */
export function newestChangeIn(file: unknown, now: Date = new Date()): string | null {
  if (!isRecord(file)) return null;
  const found: unknown[] = [file.lbpRateUpdatedAt, ...(isRecord(file.settingsUpdatedAt) ? Object.values(file.settingsUpdatedAt) : [])];
  for (const rows of Object.values(file)) {
    if (Array.isArray(rows)) for (const row of rows) if (isRecord(row)) for (const k of STAMPS) found.push(row[k]);
  }
  let newest = -Infinity;
  for (const at of found) {
    const time = typeof at === "string" ? Date.parse(at) : NaN;
    if (time <= now.getTime() && time > newest) newest = time;
  }
  return newest === -Infinity ? null : new Date(newest).toISOString();
}
