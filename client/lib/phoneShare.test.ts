// App plan item 6: in the phone app a file ESSA makes goes to the phone's share sheet (Save to Files, Drive, mail),
// because the app's web view has no downloads.
import { it, expect, beforeEach, afterEach } from "vitest";
import { shareFileFromApp, clearSharedFiles, setSharePluginsForTests, type SharePlugins } from "./phoneShare";

let log: string[];
let files: Map<string, string>;
let shareAnswer: () => Promise<unknown>;
const plugins = (): SharePlugins => ({
  async writeFile(o) { log.push(`write ${o.directory} ${o.path} ${o.encoding ?? "base64"}`); files.set(o.path, o.data); return { uri: `file:///cache/${o.path}` }; },
  async rmdir(o) { log.push(`rmdir ${o.directory} ${o.path} ${o.recursive}`); for (const k of [...files.keys()]) if (k.startsWith(`${o.path}/`)) files.delete(k); },
  async share(o) { log.push(`share ${o.files?.join(",")} ${o.title}`); return shareAnswer(); },
});
const savedTarget = process.env.NEXT_PUBLIC_ESSA_TARGET;
beforeEach(() => { process.env.NEXT_PUBLIC_ESSA_TARGET = "app"; log = []; files = new Map(); shareAnswer = async () => ({ activityType: "drive" }); setSharePluginsForTests(plugins()); });
afterEach(() => {
  setSharePluginsForTests(null);
  if (savedTarget === undefined) delete process.env.NEXT_PUBLIC_ESSA_TARGET; else process.env.NEXT_PUBLIC_ESSA_TARGET = savedTarget;
});

it("writes the file to the app's cache, in its own folder, and hands it to the share sheet", async () => {
  const r = await shareFileFromApp({ name: "essa-data-2026-12-12.json", text: "{\"income\":1}", title: "Your ESSA data" });
  expect(r).toBe("shared");
  expect(log).toEqual([
    "rmdir CACHE exports true",
    "write CACHE exports/essa-data-2026-12-12.json utf8",
    "share file:///cache/exports/essa-data-2026-12-12.json Your ESSA data",
  ]);
  expect(files.get("exports/essa-data-2026-12-12.json")).toBe("{\"income\":1}");
});

it("writes a picture from its base64 bytes", async () => {
  await shareFileFromApp({ name: "essa-report-2026-11.png", base64: "iVBORw0KGgo=", title: "ESSA report" });
  expect(log[1]).toBe("write CACHE exports/essa-report-2026-11.png base64");
  expect(files.get("exports/essa-report-2026-11.png")).toBe("iVBORw0KGgo=");
});

it("removes the last shared file before writing a new one, so only one copy ever sits in the cache", async () => {
  await shareFileFromApp({ name: "a.json", text: "1", title: "t" });
  await shareFileFromApp({ name: "b.json", text: "2", title: "t" });
  expect([...files.keys()]).toEqual(["exports/b.json"]);
});

it("says cancelled when the person closes the share sheet", async () => {
  shareAnswer = async () => { throw new Error("Share canceled"); };
  expect(await shareFileFromApp({ name: "a.json", text: "1", title: "t" })).toBe("cancelled");
});

it("says failed when the phone can't write or share it", async () => {
  shareAnswer = async () => { throw new Error("No activity found"); };
  expect(await shareFileFromApp({ name: "a.json", text: "1", title: "t" })).toBe("failed");
});

it("clearSharedFiles empties the folder (Delete account), and never throws", async () => {
  await shareFileFromApp({ name: "a.json", text: "1", title: "t" });
  await clearSharedFiles();
  expect(files.size).toBe(0);
  setSharePluginsForTests({ ...plugins(), rmdir: async () => { throw new Error("missing"); } });
  await expect(clearSharedFiles()).resolves.toBeUndefined();
});

it("on the website clearSharedFiles does nothing (there is no app cache)", async () => {
  delete process.env.NEXT_PUBLIC_ESSA_TARGET;
  await clearSharedFiles();
  expect(log).toEqual([]);
});
