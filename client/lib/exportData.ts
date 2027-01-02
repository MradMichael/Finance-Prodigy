import { activeTransactions, exportFileName, storedOriginal, type LocalFinancials } from "./localData";
import { recordExport } from "./exportReminder";
import { isAppBuild } from "./appTarget";
import { t } from "./words";
import { shareFileFromApp, type ShareResult } from "./phoneShare";

type Share = (f: { name: string; text?: string; title: string }) => Promise<ShareResult>;
let shareOverride: Share | null = null;
export function setShareForTests(s: Share | null): void { shareOverride = s; }

/**
 * "Download my data": the account's data as a JSON file, as Profile has always written it. A soft-deleted
 * transaction still has its full payload -- it's filtered from every calculation, not stripped. Left unfiltered
 * here, every transaction ever deleted (with description, amount, everything) would leave the device the moment
 * this file does. The same for the goals, debts, bills and the rest kept 30 days after they're deleted. D3: one function for Profile's button and the Overview's export reminder, and it records the
 * time on this device for the reminder.
 *
 * App plan item 6: in the phone app the same file goes to the phone's share sheet (lib/phoneShare.ts), since the
 * app's web view has no downloads, and the time is recorded only once it was shared. On the website the download
 * happens before this returns, as it always has.
 */
export function downloadDataFile(data: LocalFinancials, userId: string): Promise<"downloaded" | ShareResult> {
  const exportData = { ...data, transactions: activeTransactions(data.transactions), recentlyDeleted: undefined };
  const text = JSON.stringify(exportData, null, 2);
  if (isAppBuild()) {
    return (shareOverride ?? shareFileFromApp)({ name: exportFileName(), text, title: t("Your ESSA data") }).then((r) => {
      if (r === "shared") recordExport(userId);
      return r;
    });
  }
  downloadText(text, exportFileName());
  recordExport(userId);
  return Promise.resolve("downloaded");
}

function downloadText(text: string, name: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * "Download the original" (docs/plans/unreadable-data.md): the saved data exactly as it is stored, for when ESSA can't
 * read it. Not an export: nothing is left out, and the export reminder's time isn't recorded, since a file ESSA can't
 * read is no backup.
 */
export async function downloadOriginal(userId: string): Promise<"downloaded" | ShareResult> {
  const text = await storedOriginal(userId);
  if (text === null) return "failed";
  const name = exportFileName().replace("essa-data-", "essa-data-original-");
  if (isAppBuild()) return (shareOverride ?? shareFileFromApp)({ name, text, title: t("Your ESSA data") });
  downloadText(text, name);
  return "downloaded";
}
