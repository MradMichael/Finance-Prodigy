// The server job type-checks the sync proof, which follows imports into ../client/lib (tsconfig.tests.json). The
// phone app's plugins are client packages, not installed for the server job; the client loads them only in the app
// build, and the sync proof never reaches those calls. These stand in for their types there (paths, tsconfig.tests.json).
declare const plugin: Record<string, (...args: unknown[]) => Promise<unknown>>;
export const NativeBiometric: typeof plugin;
export const LocalNotifications: typeof plugin;
export const Preferences: typeof plugin;
export const Filesystem: typeof plugin;
export const Share: typeof plugin;
