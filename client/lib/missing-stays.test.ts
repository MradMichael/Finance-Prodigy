// TODO 152, PR A (AUDIT 2.4.203; owner, 2026-12-01): a stored figure that isn't a number (JSON keeps it as null) is never
// turned into a 0, anywhere data comes in or goes out. The row stays exactly as stored until the person edits it. A 0 that was
// typed stays a 0. A month of net worth stored without a figure stays stored, and is left out where months are read.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  DEFAULT_DATA, CURRENT_SCHEMA_VERSION, loadData, saveData, migrateFinancials, migrateIfOlder, applyGoalContribution, nextConfirmTarget, pendingBackfillCycles,
  buildRecurringConfirmLog, buildRecurringPaymentLog, nominalMonthlyEquivalent, remainingInstallments, committedMonthlyUSD,
  type LocalFinancials, type StoredGoal, type StoredRecurring,
} from "./localData";
import { computeDashboard, computeHoldingsByCurrency, toDebtInputs } from "./computeDashboard";
import { todayCalendarDay } from "./calendarDay";
import { activateSessionKey, encryptJSON, decryptJSON } from "./crypto";
import { seenOf, loadSeen } from "./syncSeen";
import { fetchAndMerge, mergeAndPush, mergeCopyIntoLocal, pullFromServer, pushToServer } from "./syncService";
import { restoreFromExport } from "./syncMerge";
import { backUpForSignOut } from "./signOutBackup";
import { downloadDataFile } from "./exportData";
import { AMOUNT_MISSING } from "./amount";
import { buildReportHtml } from "./printReport";
import { buildMonthlyReport } from "./monthlyReport";
import { currentCycleKey } from "./period";
import { fmtCur, money } from "../components/screens/shared";
import { money as overviewMoney } from "../components/overview/format";
import { fmtForeign } from "./foreignCash";
import { noticeMoney } from "./noticeMoney";

vi.mock("./auth", () => ({ getRecoveryTokenForSync: async () => null, getSession: () => ({ userId: "u1", email: "u1@example.invalid", name: "U" }) }));

const AT = "2026-11-20T09:00:00.000Z";
const CAR = { id: "a1", name: "Car", value: null, currency: "USD", createdAt: AT, updatedAt: AT };
const LOAN = { id: "d1", name: "Loan", openingBalance: null, balance: null, apr: null, minPayment: null, currency: "USD", createdAt: AT, updatedAt: AT };
const BIKE = { id: "g1", name: "Bike", emoji: "B", targetAmount: null, currentAmount: null, openingAmount: 100, currency: "USD", targetDate: "2027-03-01", createdAt: AT, updatedAt: AT };
const RENT = { id: "r1", name: "Rent", emoji: "R", amount: null, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: "2026-06-01", endDate: null, totalAmount: null, createdAt: AT, updatedAt: AT };
const WALLET = { id: "b1", name: "Wallet", paymentMethod: "cash", currency: "USD", startingBalance: null, startingDate: "2026-11-01" };
const ROW = { id: "t1", amount: null, currency: "USD", bucket: "NEEDS", description: "Tea", date: "2026-11-20", createdAt: AT, updatedAt: AT };
const STOOL = { id: "w1", name: "Stool", emoji: "W", price: null, currency: "USD", priority: "low", createdAt: AT, updatedAt: AT };
const ROME = { id: "t1", name: "Rome", startDate: "2026-12-01", endDate: "2026-12-05", budgetUSD: null, createdAt: AT, updatedAt: AT };
const EUROS = { id: "f1", kind: "spend", code: "EUR", amount: null, date: "2026-12-01", description: "Tea", createdAt: AT, updatedAt: AT };
const MONTHS = [{ ym: "2026-10", value: 5000, at: AT }, { ym: "2026-11", value: null, at: AT }];
const LISTS = { assets: [CAR], debts: [LOAN], goals: [BIKE], recurring: [RENT], trackedBalances: [WALLET], transactions: [ROW], wishlist: [STOOL], trips: [ROME], foreignEntries: [EUROS], netWorthHistory: MONTHS };
const account = (o: object = {}) => ({ ...DEFAULT_DATA, income: 3000, syncChoice: { enabled: true, decidedAt: AT }, ...LISTS, ...o }) as unknown as LocalFinancials;
/** The rows as stored: their text. */
const rows = (d: LocalFinancials) => Object.fromEntries(Object.keys(LISTS).map((k) => [k, JSON.stringify(d[k as keyof LocalFinancials])]));
const AS_STORED = rows(account());
/** The same account with each figure typed as 0. */
const ZEROS = {
  assets: [{ ...CAR, value: 0 }], debts: [{ ...LOAN, openingBalance: 0, balance: 0, apr: 0, minPayment: 0 }], goals: [{ ...BIKE, targetAmount: 0, currentAmount: 0 }], recurring: [{ ...RENT, amount: 0 }],
  trackedBalances: [{ ...WALLET, startingBalance: 0 }], transactions: [{ ...ROW, amount: 0 }], wishlist: [{ ...STOOL, price: 0 }], trips: [{ ...ROME, budgetUSD: 0 }], foreignEntries: [{ ...EUROS, amount: 0 }],
};

const store = async (d: LocalFinancials) => localStorage.setItem("essa_data_u1", await encryptJSON(JSON.stringify(d)));
const stored = async () => JSON.parse(await decryptJSON(localStorage.getItem("essa_data_u1")!)) as LocalFinancials;
let sent: LocalFinancials[];
const serve = (data: unknown, { conflictFirst = false } = {}) => {
  let conflict = conflictFirst;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: { body: string }) => {
    if (String(url).includes("pull")) return { ok: true, status: 200, json: async () => ({ ok: true, data: JSON.parse(JSON.stringify(data)), syncedAt: AT, hasRecoveryCode: false }) };
    if (conflict) { conflict = false; return { ok: false, status: 409, json: async () => ({ code: "stale_push", error: "x" }) }; }
    sent.push(JSON.parse(init.body).data);
    return { ok: true, status: 200, json: async () => ({ ok: true, syncedAt: AT }) };
  }));
};
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); activateSessionKey(new Uint8Array(32).fill(7)); sessionStorage.setItem("essa_st_v1", "t"); sent = []; }); // signed in
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("the rows stay as stored", () => {
  it("loaded", async () => { await store(account()); expect(rows(await loadData("u1"))).toEqual(AS_STORED); });
  it("loaded and saved, with another change in between", async () => {
    await store(account());
    await saveData({ ...(await loadData("u1")), income: 3100 }, "u1");
    expect((await stored()).income).toBe(3100);
    expect(rows(await stored())).toEqual(AS_STORED);
  });
  it("an older copy, as its steps run: loaded, and stored by that load", async () => {
    await store(account({ schemaVersion: CURRENT_SCHEMA_VERSION - 1 }));
    expect(rows(await loadData("u1"))).toEqual(AS_STORED);
    expect((await stored()).schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(rows(await stored())).toEqual(AS_STORED);
  });
  it("a goal from before openings, with no stored total: none is made up for it", () => {
    const { openingAmount: _o, ...old } = BIKE;
    const out = migrateFinancials(account({ schemaVersion: 6, goals: [old], transactions: [] }));
    expect(out.goals[0].currentAmount).toBeNull();
    expect(out.goals[0].openingAmount ?? null).toBeNull();
  });
  it("an old paid-off flag on a debt with no opening balance: not taken for a debt that began at 0", () => {
    const out = migrateFinancials(account({ schemaVersion: 9, debts: [{ ...LOAN, paidOffAt: AT }] }));
    expect(out.debts[0].paidOffBeforeLedger).toBeUndefined();
  });
  it("a copy at this version is the same object", () => { const d = account(); expect(migrateIfOlder(d)).toBe(d); });
  it("pulled", async () => {
    serve(account());
    const r = await pullFromServer("u1@example.invalid");
    expect(r.ok && rows(r.data)).toEqual(AS_STORED);
  });
  it("uploaded", async () => { serve(account()); await pushToServer("u1@example.invalid", account()); expect(rows(sent[0])).toEqual(AS_STORED); });
  it("uploaded by a sign-out, and by a sign-out that meets another device's changes", async () => {
    serve(account({ income: 3200 }));
    expect(await backUpForSignOut("u1", "u1@example.invalid", account())).toBe("done");
    expect(rows(sent[0])).toEqual(AS_STORED);
    localStorage.setItem("essa_seen_u1", await encryptJSON(JSON.stringify(seenOf(account()))));
    serve(account({ income: 3200 }), { conflictFirst: true });
    expect(await backUpForSignOut("u1", "u1@example.invalid", account())).toBe("done");
    expect(sent[1].income).toBe(3200);
    expect(rows(sent[1])).toEqual(AS_STORED);
  });
  it.each([["with a record of the last sync", true], ["with none", false]])("fetched and merged, %s: nothing changed, nothing to send, nothing said", async (_w, seen) => {
    if (seen) { localStorage.setItem("essa_seen_u1", await encryptJSON(JSON.stringify(seenOf(account())))); expect(await loadSeen("u1")).not.toBeNull(); }
    serve(account());
    const r = await fetchAndMerge("u1@example.invalid", () => account());
    expect(r).toMatchObject({ ok: true, localChanged: false, serverBehind: false, addedFromServer: 0, clashes: [], nonTransactionDivergence: [], conflictDetails: [] });
    if (r.ok && !r.skipped) { expect(rows(r.mergedData)).toEqual(AS_STORED); expect(rows(r.serverCopy)).toEqual(AS_STORED); }
  });
  it("a conflict's merge", async () => {
    localStorage.setItem("essa_seen_u1", await encryptJSON(JSON.stringify(seenOf(account()))));
    serve(account({ income: 3200 }));
    const r = await mergeAndPush("u1@example.invalid", account());
    expect(r).toMatchObject({ ok: true, clashes: [] });
    expect(rows(sent[0])).toEqual(AS_STORED);
  });
  it("a kept copy merged in", async () => {
    localStorage.setItem("essa_seen_u1", await encryptJSON(JSON.stringify(seenOf({ ...DEFAULT_DATA, income: 3000 } as LocalFinancials))));
    const r = await mergeCopyIntoLocal({ ...DEFAULT_DATA, income: 3000 } as LocalFinancials, account());
    if (r.newerVersion) throw new Error("newer");
    expect(rows(r.mergedData)).toEqual(AS_STORED);
  });
  it("exported, and restored from that file", async () => {
    let text = "";
    vi.stubGlobal("Blob", class { constructor(parts: string[]) { text = parts[0]; } });
    URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    downloadDataFile(account(), "u1");
    expect(rows(JSON.parse(text))).toEqual(AS_STORED);
    expect(rows(restoreFromExport({ ...DEFAULT_DATA } as LocalFinancials, JSON.parse(text)))).toEqual(AS_STORED);
  });
  it("one device's real figure for the row: taken, with nothing said", async () => {
    localStorage.setItem("essa_seen_u1", await encryptJSON(JSON.stringify(seenOf(account()))));
    serve(account({ assets: [{ ...CAR, value: 8500, updatedAt: "2026-12-01T10:00:00.000Z" }] }));
    const r = await fetchAndMerge("u1@example.invalid", () => account());
    if (!r.ok || r.skipped) throw new Error("no merge");
    expect(r.mergedData.assets[0].value).toBe(8500);
    expect(r.clashes).toEqual([]);
  });
});

// #36 read the figure as 0, and recorded that as the last sync's. Where it saved the 0 on one side only, the other still holds
// the row as it was: that side's is the one that changed since the record, so it comes back.
describe("after #36: the row comes back where one side still has it as it was", () => {
  const asRead36 = () => seenOf(account(ZEROS));
  it("saved as 0 here, still missing on the server", async () => {
    localStorage.setItem("essa_seen_u1", await encryptJSON(JSON.stringify(asRead36())));
    serve(account());
    const r = await fetchAndMerge("u1@example.invalid", () => account({ assets: ZEROS.assets, debts: ZEROS.debts, goals: ZEROS.goals, recurring: ZEROS.recurring }));
    if (!r.ok || r.skipped) throw new Error("no merge");
    expect([r.mergedData.assets[0].value, r.mergedData.debts[0].openingBalance, r.mergedData.goals[0].targetAmount, r.mergedData.recurring[0].amount]).toEqual([null, null, null, null]);
    expect(r.clashes).toEqual([]);
  });
  it("still missing here, saved as 0 on the server", async () => {
    localStorage.setItem("essa_seen_u1", await encryptJSON(JSON.stringify(asRead36())));
    serve(account({ assets: ZEROS.assets }));
    const r = await fetchAndMerge("u1@example.invalid", () => account());
    if (!r.ok || r.skipped) throw new Error("no merge");
    expect(r.mergedData.assets[0].value).toBeNull();
    expect(r.serverBehind).toBe(true);
  });
});

describe("a 0 that was typed is a 0, as before", () => {
  it("loaded and saved", async () => {
    await store(account(ZEROS));
    const d = await loadData("u1");
    expect([d.assets[0].value, d.debts[0].openingBalance, d.goals[0].targetAmount, d.recurring[0].amount, d.trackedBalances[0].startingBalance]).toEqual([0, 0, 0, 0, 0]);
    await saveData(d, "u1");
    expect((await stored()).assets[0].value).toBe(0);
  });
  it("shown", () => {
    expect([fmtCur(0, "USD"), fmtCur(0, "LBP"), fmtCur(-0, "USD"), money(0), overviewMoney(0), fmtForeign(0, "EUR"), noticeMoney(0, "USD")]).toEqual(["$0.00", "L£0", "$0.00", "$0", "$0", "€0.00", "$0"]);
  });
});

describe("shown", () => {
  it.each([["empty", null], ["not a number", NaN], ["infinity", Infinity]])("%s: \"Amount missing\", never $0, $NaN or $∞", (_w, v) => {
    expect(AMOUNT_MISSING).toBe("Amount missing");
    expect([fmtCur(v, "USD"), fmtCur(v, "LBP"), money(v), money(v, 2), overviewMoney(v), fmtForeign(v, "EUR"), noticeMoney(v, "USD"), noticeMoney(v, "LBP")]).toEqual(Array(8).fill("Amount missing"));
  });
});

describe("a month of net worth stored without a figure", () => {
  const now = new Date("2026-12-01T10:00:00");
  beforeEach(() => { vi.useFakeTimers({ now, toFake: ["Date"] }); });
  afterEach(() => { vi.useRealTimers(); });
  it("isn't on the chart, and \"last month\" is the one before it", () => {
    const d = account({ assets: [], debts: [], goals: [], recurring: [], trackedBalances: [], transactions: [], emergencyFundBalance: 5100, emergencyFundOpeningBalance: 5100 });
    const x = computeDashboard(d);
    expect(x.netWorthTrend).toEqual([{ ym: "2026-10", value: 5000, at: AT }, { ym: "2026-12", value: 5100 }]);
    expect(x.netWorth.total).toBe(5100);
  });
});

describe("nothing is asked or written from a recurring payment whose amount is missing", () => {
  const rent = RENT as unknown as StoredRecurring;
  const today = todayCalendarDay();
  it("no cycle to confirm, none to back-fill, no entry built", () => {
    expect(nextConfirmTarget(rent, [], account(), today)).toBeNull();
    expect(nextConfirmTarget({ ...rent, amount: 0 }, [], account(), today)).not.toBeNull();
    const grandfathered = { ...rent, confirmCutoverDate: "2026-11-01", totalAmount: 900 };
    expect(pendingBackfillCycles(grandfathered, [])).toEqual([]);
    expect(pendingBackfillCycles({ ...grandfathered, amount: 100 }, []).length).toBeGreaterThan(0);
    expect(buildRecurringConfirmLog(rent, 89_500, new Date("2026-12-01"))).toBeNull();
    expect(buildRecurringPaymentLog(rent, 89_500, new Date("2026-06-01T12:00:00"))).toBeNull();
    expect(buildRecurringConfirmLog({ ...rent, amount: 500 }, 89_500, new Date("2026-12-01"))!.tx.amount).toBe(500);
  });
  it("what's due doesn't list it; the sums take nothing for it; no instalments are worked out", () => {
    const d = account();
    expect(computeDashboard(d).upcomingRenewals).toEqual([]);
    expect(nominalMonthlyEquivalent(rent, [], d)).toBe(0);
    expect(committedMonthlyUSD({ ...d, recurring: [rent] }, new Date())).toBe(0);
    expect(remainingInstallments({ ...rent, totalAmount: 900 }, [], d, today)).toBeNull();
  });
});

describe("a contribution to a goal whose target is missing", () => {
  it("is an entry, and doesn't stamp the goal achieved", () => {
    const r = applyGoalContribution([BIKE as unknown as StoredGoal], "g1", 50, 89_500, {}, [])!;
    expect(r.transaction.amount).toBe(50);
    expect(r.goals[0]).toEqual(BIKE);
  });
  it("with a target, as before", () => {
    const r = applyGoalContribution([{ ...BIKE, targetAmount: 120, currentAmount: 0 } as unknown as StoredGoal], "g1", 50, 89_500, {}, [])!;
    expect(r.goals[0].achievedAt).toBeTruthy();
  });
});

describe("the printed report and the month's report", () => {
  const now = new Date("2026-12-01T10:00:00");
  beforeEach(() => { vi.useFakeTimers({ now, toFake: ["Date"] }); });
  afterEach(() => { vi.useRealTimers(); });
  const d = () => account({ debts: [{ ...LOAN, openingBalance: 900, balance: 900 }], goals: [BIKE, { ...BIKE, id: "g2", name: "Dove camera", targetAmount: 1200, currentAmount: 0, openingAmount: 0 }], transactions: [], netWorthHistory: [] });
  it("printed: the debt's minimum and the goal's target say so", () => {
    const html = buildReportHtml("U", d(), computeDashboard(d()));
    const row = (name: string) => html.slice(html.indexOf(name), html.indexOf("</tr>", html.indexOf(name)));
    expect(row("Loan")).toContain("Amount missing");
    expect(row("Loan")).not.toMatch(/\$0\/mo/);
    expect(row("Bike")).toContain("Amount missing");
    expect(row("Dove camera")).toContain("$1,200");
  });
  it("the month's report: no line for a goal with no target", () => {
    const r = buildMonthlyReport(d(), currentCycleKey(now, 1), now);
    expect(r.goals.map((g) => g.name)).toEqual(["Dove camera"]);
  });
});

it("a figure not a number in memory counts as nothing too", () => {
  const x = computeDashboard(account({ assets: [{ ...CAR, value: NaN }, { ...CAR, id: "a2", value: Infinity }], netWorthHistory: [] }));
  expect(x.netWorth.total).toBe(100);
});

it("sums take nothing for a missing figure, as before #36", () => {
  const d = account({ netWorthHistory: [] });
  const x = computeDashboard(d);
  expect(x.netWorth.total).toBe(100); // the goal's opening 100
  expect(x.debt.totalBalance).toBe(0);
  expect(toDebtInputs(d.debts, 89_500, d.transactions, d)).toEqual([]);
  expect(computeHoldingsByCurrency(d, 89_500)).toEqual({ usdAssets: 100, lbpAssets: 0, others: [], holdingsTotalUSD: 100 }); // 9-N phase 4a: no other currencies held
});
