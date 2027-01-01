// Backup, the password, and what ESSA says about this device, in French and Arabic (docs/plans/arabic.md, part 5): as
// daily-screens.languages.test.tsx, no English is left and no place in a sentence is left unfilled.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent } from "@testing-library/react";

const change = vi.fn(), strengthen = vi.fn(), need = vi.fn(), build = vi.fn(), app = vi.fn();
vi.mock("../lib/auth", () => ({ changePassword: () => change(), strengthenDataKey: () => strengthen() }));
vi.mock("../lib/dataKey", async (real) => ({ ...(await real<object>()), strongerKeyNeed: () => need() }));
vi.mock("../lib/appTarget", async (real) => ({ ...(await real<object>()), isAppBuild: () => app() }));
vi.mock("../lib/deviceUnlock", () => ({ canOfferDeviceUnlock: async () => true, deviceUnlockAccount: () => null, turnOnDeviceUnlock: vi.fn(), forgetDeviceUnlock: vi.fn() }));
vi.mock("../lib/phoneReminders", () => ({ phoneRemindersOn: () => false, cashNudgeOn: () => true, setCashNudgeOn: vi.fn(), setPhoneRemindersOn: async (id: string) => id === "yes" }));
vi.mock("../lib/testApp", () => ({ RELEASES_PAGE: "#", testBuildNumber: () => build(), newerTestFile: async () => ({ build: 12, url: "#" }) }));

import { later, said, speak, t } from "../lib/words";
import { checkEach, checkEachAfter, checkWords, pressWord } from "./everyWord.fixture";
import { CHANGE_PASSWORD } from "../lib/passwordMessages";
import { STRONGER_KEY } from "../lib/strongerKeyMessages";
import { syncStopText } from "../lib/appUpdate";
import { WHATS_NEW } from "../lib/whatsNew";
import AppFirstOpenNote from "./AppFirstOpenNote";
import AppUpdateScreen from "./AppUpdateScreen";
import BackupSwitch from "./BackupSwitch";
import ChangePassword from "./ChangePassword";
import DeviceUnlockSetting from "./DeviceUnlockSetting";
import OfflineNotice from "./OfflineNotice";
import PhoneRemindersSetting from "./PhoneRemindersSetting";
import RecoveryCodeModal from "./RecoveryCodeModal";
import RecurringModelNoticeModal from "./RecurringModelNoticeModal";
import ResetDataPanel from "./ResetDataPanel";
import SignOutDialog from "./SignOutDialog";
import * as storage from "./StorageKeep";
import StrongerKey from "./StrongerKey";
import StrongerKeyNote from "./StrongerKeyNote";
import SyncChoicePrompt from "./SyncChoicePrompt";
import TestAppNotice from "./TestAppNotice";
import * as version from "./VersionCheck";

const none = () => {};
const soon = () => act(async () => {});
beforeEach(() => { localStorage.clear(); need.mockReturnValue(null); build.mockReturnValue(null); app.mockReturnValue(true); });
afterEach(() => { speak("en", {}); cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("a sentence kept in English is worded where it's shown, and a message that isn't one is shown as it came", () => {
  const kept = later("Checking…");
  speak("fr", { "Checking…": "Recherche…" });
  expect([kept, said(kept), said("from the server")]).toEqual(["Checking…", "Recherche…", "from the server"]);
});

it("the backup switch, and the question when an account opens", () => {
  for (const encrypts of [true, false, null]) {
    checkEach(() => <BackupSwitch on encrypts={encrypts} busy={false} onChoose={none} />, () => fireEvent.click(document.querySelector("[role=switch]")!));
    for (const hasServerCopy of [true, false]) checkEach(() => <SyncChoicePrompt hasServerCopy={hasServerCopy} encrypts={encrypts} busy={false} onChoose={none} />);
  }
  checkEach(() => <BackupSwitch on={false} encrypts busy={false} onChoose={none} />);
});

it("signing out", () => {
  for (const phase of ["backing", "failed", "backedUp", "refused"] as const) checkEach(() => <SignOutDialog phase={phase} onSignOutNow={none} onTryAgain={none} onStay={none} />);
});

it("erasing everything: what goes, and the word to type", () => {
  const erase = vi.fn();
  for (const n of [0, 1, 2, 7, 40]) for (const backupOn of [true, false])
    checkEach(() => <ResetDataPanel counts={{ transactions: n, goals: n, debts: n, recurring: n }} backupOn={backupOn} hasKeptCopy onConfirm={erase} />, () => {
      pressWord("Reset all data");
      for (const word of ["*", "reset", t("reset")]) {
        fireEvent.change(document.querySelector("#reset-confirm")!, { target: { value: word } });
        pressWord("Erase everything");
      }
      expect(erase).toHaveBeenCalledTimes(2); // not for the first
      erase.mockClear();
    });
});

it("the password, and the recovery code", async () => {
  const type = (...typed: string[]) => [...document.querySelectorAll("input")].forEach((box, i) => fireEvent.change(box, { target: { value: typed[i] } }));
  const form = async (...typed: string[]) => { pressWord("Change password"); type(...typed); fireEvent.submit(document.querySelector("form")!); await soon(); };
  change.mockResolvedValue({ ok: true, fingerprintOff: true });
  await checkEachAfter(() => <ChangePassword userId="u1" />, () => form("1", "2", "3"));
  await checkEachAfter(() => <ChangePassword userId="u1" />, () => form("1", "2", "2"));
  change.mockRejectedValue(new Error());
  await checkEachAfter(() => <ChangePassword userId="u1" />, () => form("1", "2", "2"));
  checkEach(() => <RecoveryCodeModal code="1-2" onContinue={none} />);
  const messages = (all: object) => Object.values(all).map((m) => (typeof m === "function" ? m("*") : m) as string);
  checkWords(() => [...messages(CHANGE_PASSWORD), ...messages(STRONGER_KEY)]);
});

it("the stronger lock, on Home and in Profile", async () => {
  for (const which of ["key", "code"]) {
    need.mockReturnValue(which);
    checkEach(() => <StrongerKeyNote userId="u1" onOpenProfile={none} />);
    for (const answer of [{ ok: true, replaced: true, fingerprintOff: true }, { ok: true, replaced: false }]) {
      strengthen.mockResolvedValue(answer);
      await checkEachAfter(() => <StrongerKey userId="u1" codeOnScreen={false} onCode={none} />, async () => {
        fireEvent.change(document.querySelector("input")!, { target: { value: "1" } });
        fireEvent.submit(document.querySelector("form")!);
        await soon();
      });
    }
  }
});

it("the phone app's own: its copy, its reminders, its unlock, its updates", async () => {
  for (const backupOn of [true, false]) await checkEachAfter(() => <AppFirstOpenNote userId="u1" backupOn={backupOn} onOpenProfile={none} />, soon);
  await checkEachAfter(() => <DeviceUnlockSetting userId="u1" />, soon);
  for (const id of ["yes", "no"]) await checkEachAfter(() => <PhoneRemindersSetting userId={id} />, async () => { pressWord("Turn on"); await soon(); });
  for (const test of [null, 9]) {
    build.mockReturnValue(test);
    for (const kind of ["newer", "outdated"] as const) { checkEach(() => <AppUpdateScreen kind={kind} />); checkWords(() => [syncStopText(kind, "")]); }
  }
  await checkEachAfter(() => <TestAppNotice />, soon);
});

it("this browser: offline, its storage, its version, and a notice from before", async () => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
  for (const backsUp of [true, false]) checkEach(() => <OfflineNotice backsUp={backsUp} />);
  delete (navigator as { onLine?: unknown }).onLine;
  const { default: StorageKeep, ...kept } = storage;
  await checkEachAfter(() => <StorageKeep />, soon);
  const { default: VersionCheck, versionLine, ...checks } = version;
  await checkEachAfter(() => <VersionCheck />, soon);
  const shown = (all: object) => Object.values(all).map((m) => said(m as string));
  checkWords(() => [...shown(kept), ...shown(checks), versionLine({ build: "1", commit: null }), versionLine({ build: "1", commit: "2" }), WHATS_NEW.title, WHATS_NEW.ok]);
  for (const n of [0, 1, 5]) checkEach(() => <RecurringModelNoticeModal outstandingCount={n} onDismiss={none} />);
});
