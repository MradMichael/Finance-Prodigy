// docs/plans/backup-wording.md: what each screen says about who can read the backup is what the app does. A device that holds
// both the password's and the recovery code's keys encrypts what it sends; one that doesn't sends it readable. Both are said.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

const SESSION = { userId: "u1", email: "u1@example.test", name: "U One" };
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), back: vi.fn() }) }));
vi.mock("../lib/auth", () => ({
  getSession: () => signedIn ? SESSION : null, hasValidSession: () => true, signOut: vi.fn(), updateProfile: vi.fn(),
  deleteAccount: vi.fn(), ensureFirstUserIsAdmin: vi.fn(), regenerateRecoveryCode: vi.fn(), getRecoveryTokenForSync: vi.fn(async () => undefined),
  signIn: vi.fn(), signUp: vi.fn(), recoverAccount: vi.fn(), updateDevicePassword: vi.fn(), restartDeviceFromServer: vi.fn(),
}));
vi.mock("../lib/analytics", () => ({ isAnalyticsOptedIn: () => false, setAnalyticsOptIn: vi.fn() }));
let signedIn = true;

import ProfilePage from "../app/profile/page";
import SignInPage from "../app/sign-in/page";
import SignUpPage from "../app/sign-up/page";
import RecoverPage from "../app/recover/page";
import BackupSwitch from "./BackupSwitch";
import SyncChoicePrompt from "./SyncChoicePrompt";
import { ThemeProvider } from "../contexts/ThemeContext";
import { DEFAULT_DATA, saveData, type LocalFinancials } from "../lib/localData";
import { activateSessionKey } from "../lib/crypto";
import { backupKeyForUpload, canSealUpload, storeBackupSecrets, adoptBackupKey, newBackupKey, wrapBackupKey, deriveWrapKey } from "../lib/backupKey";

const DEK = new Uint8Array(32).fill(7);
const CODE = "ABCD-EFGH-JKLM";
const words = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
const ENCRYPTED = "Each copy is encrypted on this device before it's sent, so our server can't read it.";
const READABLE = "This device can't encrypt the copy yet, so our server can read what it sends.";
const OLD_CLAIM = /isn.t end-to-end encrypted|not end-to-end encrypted/i;

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); activateSessionKey(DEK); signedIn = true; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("whether this device encrypts what it uploads", () => {
  const says = async () => {
    const said = await canSealUpload("u1", DEK);
    expect(said).toBe((await backupKeyForUpload("u1", DEK)) !== null); // what the upload itself then does
    return said;
  };
  it("not with nothing kept, nor with the password alone", async () => {
    expect(await says()).toBe(false);
    await storeBackupSecrets("u1", DEK, SESSION.email, { password: "one-made-up-pass" });
    expect(await says()).toBe(false);
  });
  it("yes with the password and the recovery code", async () => {
    await storeBackupSecrets("u1", DEK, SESSION.email, { password: "one-made-up-pass", recoveryCode: CODE });
    expect(await says()).toBe(true);
  });
  it("yes with a key taken from the server's own encrypted copy, no when that copy has no recovery lock", async () => {
    const bk = newBackupKey();
    const pw = await wrapBackupKey(bk, await deriveWrapKey("password", "one-made-up-pass", SESSION.email));
    await adoptBackupKey("u1", DEK, bk, { password: pw, recovery: await wrapBackupKey(bk, await deriveWrapKey("recovery", CODE, SESSION.email)) });
    expect(await says()).toBe(true);
    await adoptBackupKey("u1", DEK, bk, { password: pw });
    expect(await says()).toBe(false);
  });
  it("and asking makes no key", async () => {
    await storeBackupSecrets("u1", DEK, SESSION.email, { password: "one-made-up-pass", recoveryCode: CODE });
    const before = localStorage.getItem("essa_backup_keys_u1");
    await canSealUpload("u1", DEK);
    expect(localStorage.getItem("essa_backup_keys_u1")).toBe(before);
  });
});

describe("Profile, with backup on", () => {
  const open = async () => {
    await saveData({ ...DEFAULT_DATA, income: 3000, syncChoice: { enabled: true, decidedAt: "2026-12-01T12:00:00.000Z" } } as LocalFinancials, "u1");
    render(<ThemeProvider><ProfilePage /></ThemeProvider>);
    await screen.findByRole("switch", { name: /automatic backup/i });
  };
  it("a device with both keys: the server can't read it", async () => {
    await storeBackupSecrets("u1", DEK, SESSION.email, { password: "one-made-up-pass", recoveryCode: CODE });
    await open();
    await vi.waitFor(() => expect(words()).toContain(ENCRYPTED));
    expect(words()).not.toContain(READABLE);
    expect(words()).not.toMatch(OLD_CLAIM);
  });
  it("a device without them: the server can, and how to change that", async () => {
    await open();
    await vi.waitFor(() => expect(words()).toContain(READABLE));
    expect(words()).toContain("sign in again with your password, then tap Generate new recovery code in Profile.");
    expect(words()).not.toContain(ENCRYPTED);
  });
});

describe("the switch and the prompt", () => {
  it("say nothing about it until it's known", () => {
    render(<BackupSwitch on encrypts={null} busy={false} onChoose={vi.fn()} />);
    expect(words()).not.toMatch(/server can/i);
  });
  it("off: a kept copy may be from before, so it isn't called safe", () => {
    render(<BackupSwitch on={false} encrypts busy={false} onChoose={vi.fn()} />);
    expect(words()).toContain("If that copy was sent before ESSA encrypted your backups, our server can read it.");
  });
  it.each([[true, ENCRYPTED], [false, READABLE]] as const)("the prompt, when this device encrypts: %s", (encrypts, sentence) => {
    for (const hasServerCopy of [true, false]) {
      render(<SyncChoicePrompt hasServerCopy={hasServerCopy} encrypts={encrypts} busy={false} onChoose={vi.fn()} />);
      expect(words()).toContain(sentence);
      expect(words()).not.toMatch(OLD_CLAIM);
      // The copy already there may be an older, readable one, whatever this device sends next.
      expect(words().includes("If the copy there now was sent before ESSA encrypted your backups, our server can read it.")).toBe(hasServerCopy);
      cleanup();
    }
  });
});

describe("signed out, where ESSA can't know the account", () => {
  beforeEach(() => { signedIn = false; });
  it.each([["sign-in", () => <SignInPage />], ["recover", () => <RecoverPage />]])("%s: encrypted, with the exception said", (_n, page) => {
    render(<ThemeProvider>{page()}</ThemeProvider>);
    expect(words()).toMatch(/encrypted on your device first, so our server can.t read it, except on an older account that hasn.t made a new recovery code since ESSA began encrypting backups\./);
    expect(words()).not.toMatch(OLD_CLAIM);
  });
  it("sign-up: about the new account only", () => {
    render(<ThemeProvider><SignUpPage /></ThemeProvider>);
    expect(words()).toContain("If you turn on backup, a new account's copy on our server is encrypted on this device first, so our server can't read it.");
    expect(words()).not.toMatch(OLD_CLAIM);
  });
});
