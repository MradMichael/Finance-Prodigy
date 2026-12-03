// TODO 152, PR B3b (owner, 2026-12-03: the revised B3 plan, approved; stored data). A month whose stored net worth leaves out an
// entry with a missing amount is stored with its figure and a mark: the entries' names as the line read then (N1, `leftOut`),
// `[]` when nothing is left out (addition 2). This covers what the lib does with it:
// - the merge keeps a mark an older build's row doesn't know (addition 2): a row picked without the key takes the other side's
//   non-empty list; an empty list carries nothing (a clear stays a clear), nor does a gap (the gap wins); two rows without the
//   key (a month from before B3b) stay exactly as they are;
// - round trips (addition 5): the export's JSON read back through the migration keeps it; a month stored before B3b reads,
//   compares and charts exactly as today;
// - the chart's line (N4, addition 3, L1): "Dec 2026 is incomplete. Not counted, amount missing: ..." with up to three names
//   and "and N more"; the printed report gives the full list for each month among the twelve it covers;
// - G2: a contribution never stamps a goal achieved while an entry feeding it is left out; a stamp already there is kept;
// - the goal's line (owner, 2026-12-03): "Amount missing on <entry>. Fix it to confirm this goal." and its plural.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { computeDashboard, storedMonths } from "./computeDashboard";
import { DEFAULT_DATA, migrateFinancials, applyGoalContribution, type LocalFinancials, type StoredGoal } from "./localData";
import { mergeFinancials } from "./syncMerge";
import { seenOf } from "./syncSeen";
import { incompleteMonthLine } from "./missing";
import { goalFixSentence } from "./missingEntries";
import { buildReportHtml } from "./printReport";
import { asCalendarKey } from "./period";

const NOW = new Date("2026-12-04T10:00:00");
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });

const AT = "2026-11-20T09:00:00.000Z";
const LATER = "2026-12-03T09:00:00.000Z";
const GUM = "Gum (01/12/2026)";
const acct = (o: object = {}) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, recurringModelNoticeSeen: true, ...o }) as unknown as LocalFinancials;
const DEC = (o: object = {}) => ({ ym: "2026-12", value: 500, at: AT, ...o });
const hist = (...rows: object[]) => acct({ netWorthHistory: rows });

describe("addition 2: the merge keeps a mark a row written by an older build doesn't know", () => {
  /** December after a merge on this device, with the server's copy at the last sync as its record. */
  const merged = (base: LocalFinancials, local: LocalFinancials, server: LocalFinancials, ym = "2026-12") =>
    mergeFinancials(local, server, NOW, seenOf(base)).data.netWorthHistory.find((m) => m.ym === ym);
  it("the mark here, an older build's row from the server: the server's figure, the mark kept", () => {
    const base = hist(DEC({ leftOut: [GUM] }));
    expect(merged(base, base, hist({ ym: "2026-12", value: 520, at: LATER }))).toEqual({ ym: "2026-12", value: 520, at: LATER, leftOut: [GUM] });
  });
  it("the mark on the server, an older build's row here: this device's figure, the mark kept", () => {
    const base = hist(DEC({ leftOut: [GUM] }));
    expect(merged(base, hist({ ym: "2026-12", value: 520, at: LATER }), base)).toEqual({ ym: "2026-12", value: 520, at: LATER, leftOut: [GUM] });
  });
  it("a clear against an old mark: the clear stays a clear", () => {
    const base = hist(DEC({ value: 400, at: "2026-11-01T00:00:00.000Z" }));
    expect(merged(base, hist(DEC({ value: 530, at: LATER, leftOut: [] })), hist(DEC({ leftOut: [GUM] })))).toEqual({ ym: "2026-12", value: 530, at: LATER, leftOut: [] });
  });
  it("an older build's row picked, an empty list on the other side: nothing carried (an empty list carries nothing)", () => {
    const base = hist(DEC({ leftOut: [] }));
    expect(merged(base, base, hist({ ym: "2026-12", value: 520, at: LATER }))).toEqual({ ym: "2026-12", value: 520, at: LATER });
  });
  it("a gap picked: the gap wins, no mark carried onto it", () => {
    const base = hist(DEC({ leftOut: [GUM] }));
    expect(merged(base, base, hist({ ym: "2026-12", value: null, at: LATER }))).toEqual({ ym: "2026-12", value: null, at: LATER });
  });
  it("two rows without the key (a month from before B3b): exactly as today's merge", () => {
    const NOV = { ym: "2026-11", value: 480, at: AT };
    const base = hist(NOV);
    expect(merged(base, base, hist({ ...NOV, value: 490, at: LATER }), "2026-11")).toEqual({ ym: "2026-11", value: 490, at: LATER });
    expect(merged(base, hist({ ...NOV, value: 470, at: LATER }), base, "2026-11")).toEqual({ ym: "2026-11", value: 470, at: LATER });
  });
});

describe("addition 5: round trips", () => {
  it("the export's JSON, read back through the migration (Profile's import, a pull after signing in): the mark kept", () => {
    const d = hist({ ym: "2026-10", value: 300, at: AT, leftOut: ["A (01/10/2026)", "B (02/10/2026)"] }, { ym: "2026-11", value: 480, at: AT, leftOut: [] }, DEC());
    const back = migrateFinancials(JSON.parse(JSON.stringify(d)));
    expect(back.netWorthHistory).toEqual(d.netWorthHistory);
  });
  it("a month stored before B3b (no key) reads, compares and charts as today: no key added, a base", () => {
    const NOV = { ym: "2026-11", value: 480, at: AT };
    const d = hist(NOV);
    expect(storedMonths(d)).toEqual([NOV]);
    const dash = computeDashboard(d);
    expect(dash.netWorthTrend[0]).toEqual(NOV);
    expect(dash.netWorthBase.latest).toEqual({ ym: "2026-11", value: 480 });
  });
});

describe("N4 and addition 3: the chart's points and its line", () => {
  it("one line per month, up to three names, then \"and N more\"; the full list when not capped", () => {
    const ym = asCalendarKey("2026-12");
    expect(incompleteMonthLine(ym, [GUM], 3)).toBe("Dec 2026 is incomplete. Not counted, amount missing: Gum (01/12/2026).");
    expect(incompleteMonthLine(ym, ["A", "B"], 3)).toBe("Dec 2026 is incomplete. Not counted, amount missing: A and B.");
    expect(incompleteMonthLine(ym, ["A", "B", "C"], 3)).toBe("Dec 2026 is incomplete. Not counted, amount missing: A, B and C.");
    expect(incompleteMonthLine(ym, ["A", "B", "C", "D", "E"], 3)).toBe("Dec 2026 is incomplete. Not counted, amount missing: A, B, C and 2 more.");
    expect(incompleteMonthLine(ym, ["A", "B", "C", "D", "E"])).toBe("Dec 2026 is incomplete. Not counted, amount missing: A, B, C, D and E.");
  });
  it("this month's point carries the entries the figure leaves out, from the same list as net worth's line; a stored month keeps its own", () => {
    const CAR = { id: "g1", name: "Car fund", emoji: "🚗", targetAmount: 1000, openingAmount: 1000, currentAmount: 1000, currency: "USD", targetDate: "2027-06-01", createdAt: AT };
    const TOPUP = { id: "x1", amount: null, currency: "USD", bucket: "SAVINGS", paymentMethod: "card", description: "Top-up", date: "2026-12-02", goalId: "g1", createdAt: AT, updatedAt: AT };
    const dash = computeDashboard(acct({ goals: [CAR], transactions: [TOPUP], netWorthHistory: [{ ym: "2026-11", value: 480, at: AT, leftOut: [GUM] }] }));
    expect(dash.netWorthTrend.map((p) => [p.ym, p.leftOut ?? "-"])).toEqual([["2026-11", [GUM]], ["2026-12", ["Top-up (02/12/2026)"]]]);
    // Nothing left out this month: its point has no list (as today).
    expect(computeDashboard(acct({ netWorthHistory: [{ ym: "2026-11", value: 480, at: AT }] })).netWorthTrend.at(-1)).toEqual({ ym: "2026-12", value: 0 });
  });
  it("the printed report: under net worth, a line for each incomplete month among the twelve, with every name", () => {
    const names = ["A (01/10/2026)", "B (02/10/2026)", "C (03/10/2026)", "D (04/10/2026)"];
    const d = hist({ ym: "2026-10", value: 300, at: AT, leftOut: names }, { ym: "2026-11", value: 480, at: AT, leftOut: [] });
    const html = buildReportHtml("U One", d, computeDashboard(d));
    expect(html).toContain("Oct 2026 is incomplete. Not counted, amount missing: A (01/10/2026), B (02/10/2026), C (03/10/2026) and D (04/10/2026).");
    expect(html).not.toContain("Nov 2026 is incomplete");
  });
});

describe("G2: the achieved date is never stamped while an entry feeding the goal is left out", () => {
  const G = { id: "g1", name: "Car fund", emoji: "🚗", targetAmount: 1000, openingAmount: 900, currentAmount: 900, currency: "USD", targetDate: "2027-06-01", createdAt: AT } as StoredGoal;
  const LEFT = { id: "x1", amount: null, currency: "USD", bucket: "SAVINGS", paymentMethod: "card", description: "Oar", date: "2026-11-30", goalId: "g1", createdAt: AT, updatedAt: AT };
  it("a contribution that reaches the target with one left out: no stamp", () => {
    const r = applyGoalContribution([G], "g1", 100, 89_500, { date: "2026-12-04" }, [LEFT as never])!;
    expect(r.goals[0].achievedAt).toBeUndefined();
  });
  it("with none left out: stamped today, as before", () => {
    const r = applyGoalContribution([G], "g1", 100, 89_500, { date: "2026-12-04" }, [])!;
    expect(r.goals[0].achievedAt).toBe("2026-12-04");
  });
  it("a stamp already there is kept, with one left out", () => {
    const r = applyGoalContribution([{ ...G, achievedAt: "2026-11-15" }], "g1", 100, 89_500, { date: "2026-12-04" }, [LEFT as never])!;
    expect(r.goals[0].achievedAt).toBe("2026-11-15");
  });
});

describe("the goal's line (owner, 2026-12-03)", () => {
  it("one entry, and several as E3's plural", () => {
    expect(goalFixSentence(["Top-up (02/12/2026)"])).toBe("Amount missing on Top-up (02/12/2026). Fix it to confirm this goal.");
    expect(goalFixSentence(["Top-up (02/12/2026)", "Oar (03/12/2026)"])).toBe("Amounts missing on Top-up (02/12/2026) and Oar (03/12/2026). Fix them to confirm this goal.");
    expect(goalFixSentence([])).toBe("");
  });
});
