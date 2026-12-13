// App plan item 7 (owner, 2026-12-12): an "update ESSA" screen when the app is older than the data.
//
// ESSA stops syncing when the backup was saved by a newer version (the schema floor) or the server refuses this
// build (the build floor), and says "Reload ESSA to update it". On the website a reload fetches the new build. A
// store app updates only from the store, so in the app the same stops say to update from Google Play and open a
// screen that links there (components/AppUpdateScreen.tsx). Wording for the owner to approve.
import { isAppBuild } from "./appTarget";

export type SyncStop = "newer" | "outdated";

/** The Android app's id (capacitor.config.json, checked by lib/appUpdate.test.ts). Final once published. */
const APP_ID = "com.mradmichael.essa";

export const APP_UPDATE = {
  newer: "Your backup was saved by a newer version of ESSA, so this phone has stopped syncing. Update ESSA from Google Play. Until then, changes stay on this phone.",
  outdated: "This version of ESSA is out of date, so this phone has stopped syncing. Update ESSA from Google Play. Until then, changes stay on this phone.",
  title: "Update ESSA",
  open: "Open Google Play",
  later: "Not now",
} as const;

/** The app's page on Google Play. Android opens it in the Play Store app; until ESSA is published it finds nothing. */
export function storeUrl(): string { return `https://play.google.com/store/apps/details?id=${APP_ID}`; }

/** The sentence for a sync stop: the website's own on the website, the store's in the app. */
export function syncStopText(kind: SyncStop, websiteText: string): string {
  return isAppBuild() ? APP_UPDATE[kind] : websiteText;
}
