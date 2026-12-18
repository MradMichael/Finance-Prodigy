// The Android app's version, from client/package.json's "version".
// versionName is that version as written; versionCode, the number Google Play compares, is
// major * 10000 + minor * 100 + patch, so each part runs 0 to 99 and every later version gets a higher code.
// android/app/build.gradle applies the same rule; the Android workflow checks the built app agrees with this file.
//
// Run as a script, it prints "<versionCode> <versionName>" for package.json's version.
import { readFileSync } from "node:fs";
import { pathToFileURL, fileURLToPath } from "node:url";

/** @param {string} version @returns {{ name: string, code: number }} */
export function androidVersion(version) {
  const m = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(version);
  if (!m) throw new Error(`The app version must be three numbers like 1.2.3, not "${version}"`);
  const [major, minor, patch] = m.slice(1).map(Number);
  if (minor > 99 || patch > 99) throw new Error(`Each part after the first must be 0 to 99: "${version}"`);
  const code = major * 10000 + minor * 100 + patch;
  if (code < 1) throw new Error(`The app version must be above 0.0.0: "${version}"`);
  return { name: version, code };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pkg = JSON.parse(readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"));
  const { code, name } = androidVersion(pkg.version);
  console.log(`${code} ${name}`);
}
