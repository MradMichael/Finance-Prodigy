// The backup choice read out of a record ESSA can't otherwise read (docs/plans/restore-keeps-backup-choice.md).
import { describe, it, expect, beforeEach } from "vitest";
import { DEFAULT_DATA, deviceBackupChoice, saveData, type LocalFinancials } from "./localData";
import { activateSessionKey, encryptJSON } from "./crypto";

const KEY = "essa_data_u1";
const ON = { enabled: true, decidedAt: "2026-12-01T12:00:00.000Z" };
const OFF = { enabled: false, decidedAt: "2026-12-02T12:00:00.000Z" };
const store = async (record: unknown) => localStorage.setItem(KEY, await encryptJSON(JSON.stringify(record)));

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); activateSessionKey(new Uint8Array(32).fill(7)); });

it("a record that reads as usual gives its choice, on or off", async () => {
  await saveData({ ...DEFAULT_DATA, syncChoice: ON } as LocalFinancials, "u1");
  expect(await deviceBackupChoice("u1")).toEqual({ syncChoice: ON });
  await saveData({ ...DEFAULT_DATA, syncChoice: OFF } as LocalFinancials, "u1");
  expect(await deviceBackupChoice("u1")).toEqual({ syncChoice: OFF });
});

it("a record with a broken entry still gives it", async () => {
  await store({ ...DEFAULT_DATA, transactions: [null], syncChoice: ON });
  expect(await deviceBackupChoice("u1")).toEqual({ syncChoice: ON });
});

describe("no choice to give", () => {
  it("nothing stored, or no choice made", async () => {
    expect(await deviceBackupChoice("u1")).toBeNull();
    await store({ ...DEFAULT_DATA, transactions: [null] });
    expect(await deviceBackupChoice("u1")).toBeNull();
  });

  it.each([["yes"], [{ enabled: "true", decidedAt: ON.decidedAt }], [{ enabled: true }], [null]])("the choice itself is broken: %j", async (syncChoice) => {
    await store({ ...DEFAULT_DATA, transactions: [null], syncChoice });
    expect(await deviceBackupChoice("u1")).toBeNull();
  });

  it("a record that doesn't open, or isn't an account", async () => {
    await store([1, 2]);
    expect(await deviceBackupChoice("u1")).toBeNull();
    await store({ ...DEFAULT_DATA, syncChoice: ON });
    activateSessionKey(new Uint8Array(32).fill(9));
    expect(await deviceBackupChoice("u1")).toBeNull();
  });
});
