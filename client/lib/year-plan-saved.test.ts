// The year plan is saved with the account (docs/plans/year-plan.md, part 3): one setting of its own, so the later change to it
// wins without touching the income or the payday. It's reset, exported, backed up and restored with the rest. Schema 21: an
// older ESSA can't read a copy that may hold one, nor write over it.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  CURRENT_SCHEMA_VERSION, DEFAULT_DATA, SETTING_KEYS, isEmptyFinancials, isFromNewerVersion, migrateFinancials, resetFinancials, settingsEdited, type LocalFinancials,
} from "./localData";
import { activateSessionKey, strongTokenFor } from "./crypto";
import { SEALED_SCHEMA_OFFSET, backupKeyForUpload, isSealedCopy, storeBackupSecrets } from "./backupKey";
import { mergeFinancials, restoreFromExport, restoreOverBackup } from "./syncMerge";
import { SETTING_FIELDS, seenOf, type SeenMap } from "./syncSeen";
import { buildMergeNoticeText, clashSentence, detectNonTransactionDivergence, pullFromServer, pushToServer } from "./syncService";
import { yearPlanPatch, type YearPlanSettings } from "./yearPlan";
import { SAFETY_NET, goalPot } from "./yearPlanWalk";
import { asCycleKey } from "./period";

let session: { userId: string; email: string; name: string } | null = null;
vi.mock("./auth", () => ({ getRecoveryTokenForSync: vi.fn(async () => undefined), getSession: () => session }));

const NOW = new Date("2027-01-20T12:00:00.000Z");
const MORNING = "2027-01-19T08:00:00.000Z", EVENING = "2027-01-19T18:00:00.000Z";
const PLAN: YearPlanSettings = {
  living: 700, order: [SAFETY_NET, goalPot("g1")], pay: [{ from: asCycleKey("2027-03"), amount: 2400 }],
  amounts: [{ pot: goalPot("g1"), from: asCycleKey("2027-02"), amount: 150 }],
};
const OTHER_PLAN: YearPlanSettings = { ...PLAN, living: 820 };
const account = (extra: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, income: 2000, ...extra }) as LocalFinancials;
const planned = (d: LocalFinancials, plan: YearPlanSettings | undefined, at: string) => ({ ...d, ...yearPlanPatch(d, plan, at) }) as LocalFinancials;
const names = (d: ReturnType<typeof mergeFinancials>) => d.clashes.map(clashSentence);

describe("schema 21", () => {
  it("a copy at 20 opens unchanged, with no year plan", () => {
    const { currencies, rates, ...today } = migrateFinancials(account());
    const old = { ...today, schemaVersion: 20, goals: [{ id: "g1", name: "Trip", emoji: "", targetAmount: 900, currentAmount: 100, targetDate: "2027-08-01" }] } as unknown as LocalFinancials;
    const after = migrateFinancials(old);
    expect(CURRENT_SCHEMA_VERSION).toBe(21);
    expect(after).toEqual({ ...old, currencies, rates, schemaVersion: 21 });
    expect("yearPlan" in after).toBe(false);
  });

  it("a copy at 22 is from newer code; one at 21 isn't", () => {
    expect(isFromNewerVersion({ schemaVersion: 22 })).toBe(true);
    expect(isFromNewerVersion({ schemaVersion: 21 })).toBe(false);
  });

  it("the copy an upload carries says 21, which the server's floor holds an older ESSA to", async () => {
    const sent = migrateFinancials(planned(account(), PLAN, MORNING));
    expect([sent.schemaVersion, sent.yearPlan]).toEqual([21, PLAN]);
  });
});

describe("two devices", () => {
  const before = account({ settingsUpdatedAt: { income: "2027-01-01T08:00:00.000Z" } });
  const both = (a: LocalFinancials, b: LocalFinancials, seen?: SeenMap) => [mergeFinancials(a, b, NOW, seen), mergeFinancials(b, a, NOW, seen)];

  it("is one setting, stamped alone", () => {
    expect(SETTING_KEYS).toContain("yearPlan");
    expect(SETTING_FIELDS.yearPlan).toEqual(["yearPlan"]);
    expect(yearPlanPatch(before, PLAN, MORNING)).toEqual({ yearPlan: PLAN, settingsUpdatedAt: { ...before.settingsUpdatedAt, yearPlan: MORNING } });
  });

  it("a plan made on one and a new income on the other both stay", () => {
    const raised = { ...before, income: 2300, ...settingsEdited(before, ["income"], EVENING) } as LocalFinancials;
    for (const r of both(planned(before, PLAN, MORNING), raised, seenOf(before))) {
      expect([r.data.yearPlan, r.data.income]).toEqual([PLAN, 2300]);
      expect(r.clashes).toEqual([]);
    }
  });

  it("changed on both: the later change is kept, whole, and said once", () => {
    const first = planned(before, PLAN, MORNING);
    for (const r of both(planned(first, OTHER_PLAN, EVENING), planned(first, { ...PLAN, order: [goalPot("g1"), SAFETY_NET] }, "2027-01-19T12:00:00.000Z"), seenOf(first))) {
      expect(r.data.yearPlan).toEqual(OTHER_PLAN);
      expect(names(r)).toEqual(["Both devices changed your year plan. Kept the later change."]);
      expect(JSON.stringify(r.data.clashRecords)).not.toContain("820"); // the record says it changed, not the plan itself
    }
  });

  it("taken away on one: gone on both", () => {
    const first = planned(before, PLAN, MORNING);
    for (const r of both(planned(first, undefined, EVENING), first, seenOf(first))) {
      expect(r.data.yearPlan).toBeUndefined();
      expect(r.clashes).toEqual([]);
    }
  });

  it("a device whose last sync was with the ESSA before takes the other's plan, and nothing is called a clash", () => {
    const seen = seenOf(before);
    delete seen.kinds.settings!.yearPlan;
    for (const r of both(planned(before, PLAN, MORNING), before, seen)) {
      expect(r.data.yearPlan).toEqual(PLAN);
      expect(r.clashes).toEqual([]);
    }
  });

  it("with no record of a last sync, the only plan there is stays, and its time with it", () => {
    for (const r of both(planned(before, PLAN, MORNING), before)) {
      expect(r.data.yearPlan).toEqual(PLAN);
      expect(r.data.settingsUpdatedAt?.yearPlan).toBe(MORNING);
    }
    expect(detectNonTransactionDivergence(before, planned(before, PLAN, MORNING))).toEqual([]);
  });

  it("with no record and two plans, this device's stays and the notice names it", () => {
    const here = planned(before, PLAN, MORNING), there = planned(before, OTHER_PLAN, EVENING);
    expect(mergeFinancials(here, there, NOW).data.yearPlan).toEqual(PLAN);
    const diverged = detectNonTransactionDivergence(here, there);
    expect(diverged).toEqual(["year plan"]);
    expect(buildMergeNoticeText(0, [], [], [], diverged).text)
      .toBe("Your year plan may differ from your other device — this device's copy was kept. Check Year plan if something looks off.");
  });
});

describe("reset and restore", () => {
  const mine = planned(account(), PLAN, MORNING);

  it("an account holding only a year plan isn't empty", () => {
    expect(isEmptyFinancials({ ...DEFAULT_DATA, yearPlan: PLAN } as LocalFinancials)).toBe(false);
  });

  it("a reset clears it, here and on the other device", () => {
    const gone = resetFinancials(mine, NOW);
    expect(gone.yearPlan).toBeUndefined();
    expect(mergeFinancials(mine, gone, NOW, seenOf(mine)).data.yearPlan).toBeUndefined();
  });

  it("a saved file brings it back, and a file from before leaves none", () => {
    const file = migrateFinancials(JSON.parse(JSON.stringify(mine)));
    expect(restoreFromExport(account(), file, NOW).yearPlan).toEqual(PLAN);
    expect(restoreOverBackup(account(), planned(account(), OTHER_PLAN, EVENING), file, NOW).restored.yearPlan).toEqual(PLAN);
    expect(restoreFromExport(mine, migrateFinancials({ ...account(), schemaVersion: 20 } as LocalFinancials), NOW).yearPlan).toBeUndefined();
  });
});

describe("the backup", () => {
  const EMAIL = "maya@example.test", mine = migrateFinancials(planned(account(), PLAN, MORNING));
  let stored: unknown;
  beforeEach(() => {
    localStorage.clear(); sessionStorage.clear(); stored = undefined;
    sessionStorage.setItem("essa_st_v1", "token-abc");
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const answer = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
      if (String(url).includes("/pull")) return answer({ data: stored, syncedAt: MORNING });
      stored = JSON.parse(String(init?.body)).data;
      return answer({ syncedAt: MORNING });
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); session = null; });
  const back = async () => {
    expect((await pushToServer(EMAIL, mine, { record: false })).ok).toBe(true);
    const r = await pullFromServer(EMAIL);
    if (!r.ok) throw new Error("the copy didn't come back");
    return r.data;
  };

  it("an encrypted copy holds it where the server can't read it, and gives it back", async () => {
    session = { userId: "u1", email: EMAIL, name: "Maya" };
    const key = new Uint8Array(32).fill(9);
    activateSessionKey(key);
    await strongTokenFor(EMAIL, "token-abc");
    await storeBackupSecrets("u1", key, EMAIL, { password: "correct horse battery", recoveryCode: "K7QM-4XPZ-9RTL-2WJC" });
    expect(await backupKeyForUpload("u1", key)).toBeTruthy();
    expect((await back()).yearPlan).toEqual(PLAN);
    expect(isSealedCopy(stored)).toBe(true);
    expect(JSON.stringify(stored)).not.toContain("living");
    expect((stored as { schemaVersion?: number }).schemaVersion).toBe(SEALED_SCHEMA_OFFSET + 21); // what the server's floor reads
  });

  it("a readable copy gives it back too", async () => {
    expect((await back()).yearPlan).toEqual(PLAN);
    expect(isSealedCopy(stored)).toBe(false);
  });
});
