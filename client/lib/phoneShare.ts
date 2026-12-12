// App plan item 6 (owner, 2026-12-12): in the phone app, a file ESSA makes ("Download my data", the monthly report
// picture) goes to the phone's share sheet, where the person picks Save to Files, Drive, mail and so on. The app's
// web view has no downloads, and Android's web view can't share files from the page.
//
// The file is written to the app's cache, in its own folder (exports/, the only folder file_paths.xml lets other
// apps open), then handed over. The folder is emptied before each new file and by Delete account, so at most one
// copy sits there. Nothing goes to any server.
import { isAppBuild } from "./appTarget";

export interface SharePlugins {
  writeFile(o: { path: string; data: string; directory: "CACHE"; encoding?: "utf8"; recursive?: boolean }): Promise<{ uri: string }>;
  rmdir(o: { path: string; directory: "CACHE"; recursive: boolean }): Promise<void>;
  share(o: { title?: string; files?: string[]; dialogTitle?: string }): Promise<unknown>;
}

const FOLDER = "exports";

let override: SharePlugins | null = null;
export function setSharePluginsForTests(p: SharePlugins | null): void { override = p; }
async function plugins(): Promise<SharePlugins> {
  if (override) return override;
  // Plain objects that call through, never the plugins themselves as a promise's value (lib/capacitorPlugins.test.ts).
  const fs = (await import("@capacitor/filesystem")).Filesystem as unknown as SharePlugins;
  const sh = (await import("@capacitor/share")).Share as unknown as SharePlugins;
  return { writeFile: (o) => fs.writeFile(o), rmdir: (o) => fs.rmdir(o), share: (o) => sh.share(o) };
}

export type ShareResult = "shared" | "cancelled" | "failed";

/** Writes one file to the app's cache and opens the share sheet for it. Give `text` (saved as UTF-8) or `base64`. */
export async function shareFileFromApp(f: { name: string; title: string; text?: string; base64?: string }): Promise<ShareResult> {
  try {
    const p = await plugins();
    await p.rmdir({ path: FOLDER, directory: "CACHE", recursive: true }).catch(() => {}); // none there yet is fine
    const { uri } = await p.writeFile({
      path: `${FOLDER}/${f.name}`, directory: "CACHE", recursive: true,
      ...(f.text !== undefined ? { data: f.text, encoding: "utf8" as const } : { data: f.base64 ?? "" }),
    });
    await p.share({ title: f.title, dialogTitle: f.title, files: [uri] });
    return "shared";
  } catch (e) {
    return /cancel/i.test(String((e as { message?: string })?.message ?? e)) ? "cancelled" : "failed";
  }
}

/** Removes any file left from a share. Delete account calls it. Never throws. */
export async function clearSharedFiles(): Promise<void> {
  if (!isAppBuild()) return;
  try { await (await plugins()).rmdir({ path: FOLDER, directory: "CACHE", recursive: true }); } catch { /* nothing there */ }
}
