// Profile in French and Arabic, with what each of its buttons answers (docs/plans/arabic.md, part 5): as
// daily-screens.languages.test.tsx, no English is left and no place in a sentence is left unfilled.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";

const SESSION = { userId: "u1", email: "1@2", name: "7" };
const ROUTER = { replace: vi.fn(), push: vi.fn(), back: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
const auth = vi.hoisted(() => ({ regenerate: vi.fn(), openCopy: vi.fn(), remove: vi.fn() }));
vi.mock("../../lib/auth", async (real) => ({
  ...(await real<object>()), getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn(), updateProfile: vi.fn(), ensureFirstUserIsAdmin: vi.fn(),
  regenerateRecoveryCode: () => auth.regenerate(), openKeptCopy: () => auth.openCopy(), deleteAccount: () => auth.remove(),
}));
const sync = vi.hoisted(() => ({ push: vi.fn(), pull: vi.fn(), merge: vi.fn(), choose: vi.fn(), last: vi.fn() }));
vi.mock("../../lib/syncService", async (real) => ({
  ...(await real<object>()), pushToServer: () => sync.push(), pullFromServer: () => sync.pull(), mergeAndPush: () => sync.merge(), getLastSyncTime: () => sync.last(),
  applyBackupChoice: async (_: string, data: object) => ({ data, result: sync.choose() }), recordRestoreStored: () => false, recordMergeStored: vi.fn(),
}));
const store = vi.hoisted(() => ({ fails: null as Error | null }));
vi.mock("../../lib/localData", async (real) => {
  const all = await real<typeof import("../../lib/localData")>();
  return { ...all, saveData: (...a: Parameters<typeof all.saveData>) => (store.fails ? Promise.reject(store.fails) : all.saveData(...a)) };
});
vi.mock("../../lib/analytics", () => ({ isAnalyticsOptedIn: () => false, setAnalyticsOptIn: vi.fn() }));

import { checkEachAfter, checkWords, press, pressWord } from "../../components/everyWord.fixture";
import { backupOffDeleteFailed } from "../../lib/backupOffMessages";
import { activateSessionKey } from "../../lib/crypto";
import * as damaged from "../../lib/damagedBackup";
import { dayAndTime } from "../../lib/figures";
import { DATA_UNREADABLE, DEFAULT_DATA, SAVE_FAILURE_REASON, saveData, type LocalFinancials } from "../../lib/localData";
import * as load from "../../lib/loadFailure";
import { REGENERATE } from "../../lib/recoveryMessages";
import { restoreQuestion } from "../../lib/restoreFile";
import * as elsewhere from "../../lib/signedOutElsewhere";
import * as storage from "../../lib/storageNotices";
import * as refused from "../../lib/syncRefused";
import * as service from "../../lib/syncService";
import { THEMES } from "../../lib/theme";
import { said, speak, t } from "../../lib/words";
import ProfilePage from "./page";

const DATA = { ...DEFAULT_DATA, userName: "7", income: 2000, transactions: [{ id: "t1", amount: 5, currency: "USD", bucket: "WANTS", description: "#1", date: "2026-10-18", updatedAt: "2026-10-18T08:00:00.000Z" }] } as unknown as LocalFinancials;
const FULL = new DOMException("full", "QuotaExceededError");
/** A question or a warning the browser shows: put on the page, so it's read with the rest. */
const aloud = (text: string) => { const p = document.createElement("p"); p.textContent = text; document.body.firstElementChild!.append(p); return true; };
const soon = () => act(async () => { await new Promise((done) => setTimeout(done, 0)); });
const status = () => [...document.querySelectorAll('[role="status"]')].map((s) => s.textContent).join("|");

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); store.fails = null;
  activateSessionKey(new Uint8Array(32).fill(7));
  vi.stubGlobal("confirm", aloud); vi.stubGlobal("alert", aloud);
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
  sync.last.mockReturnValue(null);
});
afterEach(() => { speak("en", {}); cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** Opens the page on this data in each language, waits until it's all there, and does something there. */
async function page(use: () => Promise<void> | void, backupOn = true) {
  await saveData({ ...DATA, syncChoice: { enabled: backupOn, decidedAt: "2026-10-01T09:00:00.000Z" } } as LocalFinancials, "u1");
  const saved = { ...localStorage };
  const asSaved = () => { localStorage.clear(); for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value as string); return <ProfilePage />; };
  await checkEachAfter(asSaved, async () => {
    await waitFor(() => expect(document.querySelector("[role=switch]")).not.toBeNull());
    await waitFor(() => expect(document.body.textContent).toContain(t("Reset all data"))); // there once the data is read
    await soon();
    await use();
    await soon();
  });
  store.fails = null;
}
/** Presses something and waits for what it answers. */
async function answer(press: () => void) { const before = status(); press(); await waitFor(() => expect(status()).not.toBe(before)); await soon(); }
const openAdvanced = () => press(t("Advanced: replace one copy with the other"));

it("the page as it opens, with every part of it open", async () => {
  sync.last.mockReturnValue("2026-10-19T18:30:00.000Z");
  for (const on of [true, false]) await page(() => { openAdvanced(); pressWord("Detailed PDF"); pressWord("Delete account & all data"); }, on);
});

it("saving the name, and deleting the account with the word typed in either language", async () => {
  auth.remove.mockResolvedValue({ serverCleanupOk: false, everSynced: true });
  await page(async () => {
    await answer(() => pressWord("Save changes"));
    pressWord("Delete account & all data");
    for (const word of ["*", "delete", t("delete")]) {
      auth.remove.mockClear();
      fireEvent.change(document.querySelector(`input[placeholder="${t("delete")}"]`)!, { target: { value: word } });
      pressWord("Delete permanently");
      await soon();
      expect(auth.remove).toHaveBeenCalledTimes(word === "*" ? 0 : 1);
    }
  });
});

it("what merging answers", async () => {
  const done = { ok: true, mergedData: DATA, syncedAt: "2026-10-19T18:30:00.000Z", addedFromServer: 0, conflictDetails: [], replacedCloses: [], firstSync: false };
  const merge = () => answer(() => { openAdvanced(); pressWord("Merge"); });
  for (const result of [done, { ok: false, error: service.STALE_PUSH_MESSAGE }, { ok: false, newerVersion: true }, { ok: false, outdatedBuild: true }]) {
    sync.merge.mockResolvedValue(result);
    await page(merge);
  }
  sync.merge.mockResolvedValue({ ok: false, notFound: true });
  for (const sent of [{ ok: true }, { ok: true, notRecorded: true }, { ok: false, error: service.BACKUP_TOO_LARGE }]) { sync.push.mockResolvedValue(sent); await page(merge); }
  sync.merge.mockResolvedValue(done);
  await page(async () => { store.fails = FULL; await merge(); store.fails = null; });
});

it("what restoring from the server answers", async () => {
  const restore = () => answer(() => { openAdvanced(); pressWord("Restore from database"); });
  for (const result of [{ ok: true, data: DATA, syncedAt: "2026-10-19T18:30:00.000Z" }, { ok: false, notFound: true }, { ok: false, error: service.UNREACHABLE }]) {
    sync.pull.mockResolvedValue(result);
    await page(restore);
  }
  sync.pull.mockResolvedValue({ ok: true, data: DATA, syncedAt: "2026-10-19T18:30:00.000Z" });
  await page(async () => { store.fails = FULL; await restore(); store.fails = null; });
});

it("what turning backup on and off answers", async () => {
  const choose = (word?: string) => answer(() => { fireEvent.click(document.querySelector("[role=switch]")!); if (word) pressWord(word); });
  for (const result of [{ ok: true }, { ok: false }, { ok: false, error: service.SEAL_FAILED }, { ok: false, declined: true, error: service.EMPTY_PUSH_DECLINED }, { ok: false, unreadable: true }]) {
    sync.choose.mockReturnValue(result);
    await page(() => choose(), false);
  }
  sync.choose.mockReturnValue({ ok: true });
  for (const word of ["Turn off and delete the server copy", "Turn off, keep the existing copy (it will stop updating)"]) await page(() => choose(word));
  await page(async () => { store.fails = FULL; await choose("Turn off and delete the server copy"); store.fails = null; });
});

it("what importing a file answers", async () => {
  const importing = (text: string) => answer(() => fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File([text], "x.json", { type: "application/json" })] } }));
  const file = JSON.stringify(DATA);
  for (const text of ["*", "{}", file]) await page(() => importing(text), false);
  await page(async () => { store.fails = FULL; await importing(file); store.fails = null; }, false);
  await page(async () => { store.fails = new Error("*"); await importing(file); store.fails = null; }, false);
  sync.pull.mockResolvedValue({ ok: false, notFound: true });
  for (const sent of [{ ok: true, syncedAt: "2026-10-19T18:30:00.000Z" }, { ok: false, error: service.UNREACHABLE }]) { sync.push.mockResolvedValue(sent); await page(() => importing(file)); }
  await page(() => importing(JSON.stringify({ ...DATA, schemaVersion: 9999 })));
  sync.pull.mockResolvedValue({ ok: false, error: service.UNREACHABLE });
  await page(() => importing(file));
});

it("what a report that can't open, a new recovery code and erasing everything answer", async () => {
  vi.spyOn(window, "open").mockReturnValue(null);
  await page(() => answer(() => pressWord("Download as PDF")));
  auth.regenerate.mockImplementation(async () => ({ ok: false, error: REGENERATE.unreachable }));
  await page(() => answer(() => pressWord("Generate new recovery code")));
  auth.regenerate.mockImplementation(async () => ({ ok: true, recoveryCode: "1-2", note: REGENERATE.noCopyYet }));
  await page(async () => { pressWord("Generate new recovery code"); await soon(); });

  const erase = () => answer(() => { pressWord("Reset all data"); fireEvent.change(document.querySelector("#reset-confirm")!, { target: { value: "reset" } }); pressWord("Erase everything"); });
  for (const sent of [{ ok: true }, { ok: false, error: service.UNREACHABLE }]) { sync.push.mockResolvedValue(sent); await page(erase); }
  await page(erase, false);
  await page(async () => { store.fails = FULL; await erase(); store.fails = null; });
});

it("copies kept of data that didn't open", async () => {
  for (const at of ["2026-10-20T09:00:00.000Z", "2026-10-21T09:00:00.000Z"]) localStorage.setItem(`essa_unreadable_u1_${at}`, "*");
  const open = () => answer(() => { for (const box of document.querySelectorAll(`input[autocomplete="off"][type="password"]`)) fireEvent.change(box, { target: { value: "*" } }); pressWord("Open and merge"); });
  for (const plain of [null, "*", JSON.stringify(DATA)]) { auth.openCopy.mockResolvedValue(plain); await page(open); }
  await page(async () => { store.fails = FULL; await open(); store.fails = null; });
});

it("what's said when this device's data, a backup or a save goes wrong", () => {
  const sentences = (all: object) => Object.entries(all).filter(([name, value]) => /^[A-Z_]+$/.test(name) && typeof value === "string" && value.includes(" ")).map(([, value]) => said(value as string));
  const failed = (error: Error) => { const { title, next } = load.loadFailure(error); return [said(title), said(next)]; };
  checkWords(() => [
    ...[damaged, load, elsewhere, storage, refused, service].flatMap(sentences),
    ...Object.values(REGENERATE).map((m) => (typeof m === "function" ? m(SAVE_FAILURE_REASON.full) : m) as string),
    ...Object.values(SAVE_FAILURE_REASON), ...Object.values(THEMES).flatMap(({ name, desc }) => [name, desc]),
    ...failed(new Error("*")), ...failed(new Error(DATA_UNREADABLE)),
    ...[null, { ok: false, unreachable: true }, { ok: false, serverStatus: 500 }, { ok: false, error: "*" }].map((r) => backupOffDeleteFailed(r as never)),
    service.serverTrouble(503), dayAndTime("2026-10-19T18:30:00.000Z"),
    ...[0, 1, 2, 7, 40].flatMap((entries) => [0, 1, 2, 7, 40].map((others) => restoreQuestion({ entries, others }))),
  ]);
});
