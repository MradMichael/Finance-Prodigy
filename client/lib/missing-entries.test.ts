// TODO 152, PR B2 (owner, 2026-12-02: E0 to E3). An entry whose amount is missing is left out of every figure (PR B, M6). B2
// names it under the figures that read a debt's balance or the safety net: "Not counted, amount missing: Gum (01/12/2026)."
// E1: its description (its category when it has none) and its day, DD/MM/YYYY (Q26). E2: an entry whose safety-net share was
// set is named under the safety net even when the share is missing too, with "share unknown". E3: where a typed figure becomes
// a correction, one sentence names them all. The month is still stored with its figure: an entry doesn't make it a gap (B).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { computeDashboard } from "./computeDashboard";
import { DEFAULT_DATA, migrateFinancials, type LocalFinancials } from "./localData";
import { buildReportHtml } from "./printReport";
import { entryName, shareWasSet, debtEntriesLeftOut, safetyNetEntriesLeftOut, fixFirstSentence } from "./missingEntries";

const NOW = new Date("2026-12-04T10:00:00");
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });

const AT = "2026-11-20T09:00:00.000Z";
const LOAN = { id: "d1", name: "Birch loan", openingBalance: 900, balance: 900, apr: 10, minPayment: 60, currency: "USD", createdAt: AT };
const CARD = { id: "d2", name: "Pine card", openingBalance: 300, balance: 300, apr: 20, minPayment: 30, currency: "USD", createdAt: AT };
const tx = (o: object) => ({ currency: "USD", bucket: "NEEDS", paymentMethod: "cash", createdAt: AT, updatedAt: AT, ...o });
/** A payment to Birch loan whose amount is missing. */
const GUM = tx({ id: "x1", amount: null, description: "Gum", date: "2026-12-01", debtId: "d1" });
/** A second one, for the plural sentence. */
const RENT = tx({ id: "x2", amount: null, description: "Rent", date: "2026-12-03", debtId: "d1" });
/** Added to the safety net, both figures missing (saved as JSON: null). */
const JAR = tx({ id: "x3", amount: null, bucket: "SAVINGS", description: "Jar", date: "2026-11-28", efAmount: null });
/** Part of it was the safety net's (a number), the amount missing. */
const COIN = tx({ id: "x4", amount: null, description: "Coin", date: "2026-11-29", efAmount: -40 });
/** Never touched the safety net, amount missing. */
const PLAIN = tx({ id: "x5", amount: null, description: "Plain", date: "2026-11-30" });
const acct = (o: object = {}) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, emergencyFundBalance: 500, emergencyFundOpeningBalance: 500, recurringModelNoticeSeen: true, debts: [LOAN, CARD], ...o }) as unknown as LocalFinancials;

describe("E1, E2: how an entry is named", () => {
  it("its description and its day, DD/MM/YYYY", () => {
    expect(entryName(GUM as never, [])).toBe("Gum (01/12/2026)");
  });
  it("with no description, its category", () => {
    expect(entryName({ ...GUM, description: "", category: "groceries" } as never, [])).toBe("Groceries (01/12/2026)");
    expect(entryName({ ...GUM, description: "  " } as never, [])).toBe("Uncategorized (01/12/2026)");
  });
  it("\"share unknown\" when asked", () => {
    expect(entryName(JAR as never, [], true)).toBe("Jar (28/11/2026, share unknown)");
  });
  it("a share was set: a number, or one that isn't (NaN on this device, null once saved); none when it never touched the safety net", () => {
    expect(shareWasSet({ efAmount: -40 })).toBe(true);
    expect(shareWasSet({ efAmount: NaN })).toBe(true);
    expect(shareWasSet({ efAmount: null })).toBe(true);
    expect(shareWasSet({})).toBe(false);
    expect(shareWasSet({ efAmount: undefined })).toBe(false);
  });
});

describe("what's left out of a debt and of the safety net", () => {
  it("a debt: its live payments whose amount is missing, and no other debt's", () => {
    const d = acct({ transactions: [GUM, RENT, tx({ id: "x6", amount: null, description: "Card", date: "2026-12-02", debtId: "d2" })] });
    expect(debtEntriesLeftOut("d1", d)).toEqual(["Gum (01/12/2026)", "Rent (03/12/2026)"]);
    expect(debtEntriesLeftOut("d2", d)).toEqual(["Card (02/12/2026)"]);
  });
  it("not a deleted payment, nor one with a figure (a typed 0 is a 0)", () => {
    const d = acct({ transactions: [{ ...GUM, deletedAt: AT }, { ...RENT, amount: 0 }, tx({ id: "x7", amount: 50, description: "Paid", date: "2026-12-02", debtId: "d1" })] });
    expect(debtEntriesLeftOut("d1", d)).toEqual([]);
  });
  it("the safety net: a share set (\"share unknown\" when it isn't a number); not an entry that never touched it", () => {
    const d = acct({ transactions: [JAR, COIN, PLAIN, { ...JAR, id: "x8", efAmount: NaN, description: "Tin" }] });
    expect(safetyNetEntriesLeftOut(d)).toEqual(["Jar (28/11/2026, share unknown)", "Coin (29/11/2026)", "Tin (28/11/2026, share unknown)"]);
  });
  it("the safety net: not a deleted entry, nor one with an amount", () => {
    const d = acct({ transactions: [{ ...JAR, deletedAt: AT }, { ...COIN, amount: 0 }] });
    expect(safetyNetEntriesLeftOut(d)).toEqual([]);
  });
});

describe("a share that isn't a number, saved and read back as a pull or an import reads it (the plan's 6.5, 2)", () => {
  it("NaN on this device is null once saved, and still named \"share unknown\"; an entry with no share stays unnamed", () => {
    const here = acct({ transactions: [{ ...JAR, efAmount: NaN }, PLAIN] });
    const back = migrateFinancials(JSON.parse(JSON.stringify(here)));
    const jar = back.transactions.find((t) => t.id === "x3")!;
    expect("efAmount" in jar && jar.efAmount === null).toBe(true);
    expect("efAmount" in back.transactions.find((t) => t.id === "x5")!).toBe(false);
    expect(computeDashboard(back).notCounted.safetyNet).toEqual(["Jar (28/11/2026, share unknown)"]);
  });
});

describe("E3: where a typed figure becomes a correction", () => {
  it("one entry: the singular sentence", () => {
    expect(fixFirstSentence(["Gum (01/12/2026)"])).toBe("Fix the missing amount on Gum (01/12/2026) first. A figure typed now will be off by that amount once it's fixed.");
  });
  it("two or more: one sentence naming them all", () => {
    expect(fixFirstSentence(["Gum (01/12/2026)", "Rent (03/12/2026)"])).toBe("Fix the missing amounts on Gum (01/12/2026) and Rent (03/12/2026) first. A figure typed now will be off by those amounts once they're fixed.");
    expect(fixFirstSentence(["A (01/12/2026)", "B (02/12/2026)", "C (03/12/2026)"])).toBe("Fix the missing amounts on A (01/12/2026), B (02/12/2026) and C (03/12/2026) first. A figure typed now will be off by those amounts once they're fixed.");
  });
  it("none: no sentence", () => {
    expect(fixFirstSentence([])).toBe("");
  });
});

describe("the dashboard's lists", () => {
  it("per debt, the safety net, and what net worth leaves out", () => {
    const x = computeDashboard(acct({ transactions: [GUM, RENT, JAR, COIN, PLAIN] })).notCounted;
    expect(x.debtEntries).toEqual({ d1: ["Gum (01/12/2026)", "Rent (03/12/2026)"] });
    expect(x.safetyNet).toEqual(["Jar (28/11/2026, share unknown)", "Coin (29/11/2026)"]);
    expect(x.netWorthEntries).toEqual(["Gum (01/12/2026)", "Rent (03/12/2026)", "Jar (28/11/2026, share unknown)", "Coin (29/11/2026)"]);
  });
  it("the debt total, the payoff plan and the plan name them too", () => {
    const x = computeDashboard(acct({ transactions: [GUM, JAR] })).notCounted;
    expect(x.debts).toEqual(["Gum (01/12/2026)"]);
    expect(x.debtPlan).toEqual(["Gum (01/12/2026)"]);
    expect(x.plan).toEqual(["Gum (01/12/2026)", "Jar (28/11/2026, share unknown)"]);
  });
  it("a payment from the safety net is named once in the plan and net worth, as the safety net names it", () => {
    const BOTH = tx({ id: "x9", amount: null, description: "Both", date: "2026-12-02", debtId: "d1", efAmount: null });
    const x = computeDashboard(acct({ transactions: [BOTH] })).notCounted;
    expect(x.debtEntries).toEqual({ d1: ["Both (02/12/2026)"] });
    expect(x.safetyNet).toEqual(["Both (02/12/2026, share unknown)"]);
    expect(x.plan).toEqual(["Both (02/12/2026, share unknown)"]);
    expect(x.netWorthEntries).toEqual(["Both (02/12/2026, share unknown)"]);
  });
  it("a debt whose balance is missing is named itself, not its payments", () => {
    const x = computeDashboard(acct({ debts: [{ ...LOAN, openingBalance: null, balance: null }], transactions: [GUM] })).notCounted;
    expect(x.debts).toEqual(["Birch loan"]);
    expect(x.debtEntries).toEqual({});
    expect(x.netWorthEntries).toEqual([]);
  });
  it("an entry doesn't make the month a gap: net worth's own list stays empty and this month keeps its figure (B)", () => {
    const x = computeDashboard(acct({ transactions: [GUM, JAR] }));
    expect(x.notCounted.netWorth).toEqual([]);
    expect(x.netWorthTrend.some((m) => m.ym === "2026-12")).toBe(true);
  });
  it("nothing missing: every list empty", () => {
    const x = computeDashboard(acct({ transactions: [{ ...GUM, amount: 50 }, { ...JAR, amount: 20, efAmount: 20 }] })).notCounted;
    expect([x.debtEntries, x.safetyNet, x.netWorthEntries, x.debts, x.debtPlan, x.plan]).toEqual([{}, [], [], [], [], []]);
  });
});

describe("the printed report", () => {
  const html = () => { const d = acct({ transactions: [GUM, JAR] }); return buildReportHtml("U", d, computeDashboard(d)).replace(/\s+/g, " "); };
  it("net worth names the entries; the debts table and the safety net each name theirs", () => {
    const h = html();
    const nw = h.indexOf("<h2>This "), sn = h.indexOf("<h2>Safety net</h2>"), debts = h.indexOf("<h2>Debts");
    expect(h.slice(0, nw)).toContain("Not counted, amount missing: Gum (01/12/2026) and Jar (28/11/2026, share unknown).");
    expect(h.slice(sn, h.indexOf("<h2>", sn + 5))).toContain("Not counted, amount missing: Jar (28/11/2026, share unknown).");
    expect(h.slice(debts, h.indexOf("<h2>", debts + 5) > 0 ? h.indexOf("<h2>", debts + 5) : undefined)).toContain("Not counted, amount missing: Gum (01/12/2026).");
  });
  it("no debt-free date in the Debts heading while a payment is left out", () => {
    expect(html()).not.toMatch(/debt-free \d/);
  });
});
