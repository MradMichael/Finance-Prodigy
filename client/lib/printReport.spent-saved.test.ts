// The PDF report's Spent and Saved match Home (docs/plans/pdf-spent-saved.md). Live on 18 Dec 2026 Home showed Spent
// $179, Saved $200, Left $2,771, and the report Spent $379, Saved $2,771 · 6.3%: it counted savings as spending.
//
// Perturbations (each turns a test here red): the report printing totalSpend as Spent; Saved as income minus
// totalSpend; the ledger header one total that adds savings; monthSummary's spent including savings.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { buildReportHtml } from "./printReport";
import { computeDashboard, monthSummary } from "./computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "./localData";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const NOW = new Date(2026, 7, 15); // 15 Aug 2026; payday 1, so the month is August
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });

const tx = (id: string, bucket: StoredTransaction["bucket"], amount: number): StoredTransaction =>
  ({ id, amount, currency: "USD", bucket, description: id, date: "2026-08-10", createdAt: "2026-08-10T09:00:00.000Z" } as StoredTransaction);
const data = (income: number, rows: StoredTransaction[]): LocalFinancials =>
  ({ ...DEFAULT_DATA, income, cycleStartDay: 1, transactions: rows } as LocalFinancials);
const report = (d: LocalFinancials, detailed = false) => buildReportHtml("Test", d, computeDashboard(d), { detailed });
/** The text of the card labelled `label` in the "This month" section. */
const card = (html: string, label: string) => {
  const m = html.match(new RegExp(`<div class="label">${label}</div><div class="value">([^<]*)</div>`));
  return m ? m[1].replace(/&middot;/g, "·") : null;
};

describe("monthSummary: Home's month arithmetic, stated once", () => {
  it("spent is needs and wants; saved is what was saved; left is after both", () => {
    const s = monthSummary({ income: 3150, needsSpend: 65, wantsSpend: 114, savingsContrib: 200, savingsRatePct: 6.3, totalSpend: 379 });
    expect(s.spent).toBe(179);
    expect(s.saved).toBe(200);
    expect(s.savedPct).toBe(6.3);
    expect(s.left).toBe(2771);
    expect(s.spentPastIncome).toBe(179 - 3150);
    expect(s.spentPctOfIncome).toBe(6);
  });
});

describe("Home and the report read the one summary", () => {
  it("Home's month cards and Left line call monthSummary and its two lines, as printReport does", () => {
    const src = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
    for (const file of ["components/FinancialDashboard.tsx", "lib/printReport.ts"]) {
      expect(src(file)).toMatch(/monthSummary\((dash\.)?month\)/);
      expect(src(file)).toMatch(/monthSpentLine\(glance, money\)/);
      expect(src(file)).toMatch(/monthLeftLine\(glance, money\)/);
    }
  });
});

describe("the report's This month card matches Home", () => {
  const live = () => data(3150, [tx("Rent share", "NEEDS", 65), tx("Dinner", "WANTS", 114), tx("To savings", "SAVINGS", 200)]);

  it("Spent $179, Saved $200 · 6.3%, and nothing reads $379", () => {
    const d = live();
    const m = computeDashboard(d).month;
    expect([m.income, m.needsSpend, m.wantsSpend, m.savingsContrib]).toEqual([3150, 65, 114, 200]); // premise
    const html = report(d);
    expect(card(html, "Spent")).toBe("$179");
    expect(card(html, "Saved")).toBe("$200 · 6.3%");
    expect(html).not.toContain("$379");
  });

  it("says what's left after spending and saving, as Home does", () => {
    const html = report(live());
    expect(html).toContain("Left after spending and saving: $2,771");
    expect(html).toContain("6% of income, before saving");
  });

  it("spending past income: the same line as Home", () => {
    const html = report(data(1000, [tx("Rent", "NEEDS", 900), tx("Trip", "WANTS", 300)]));
    expect(card(html, "Spent")).toBe("$1,200");
    expect(html).toContain("$200 more than your income");
    expect(html).toContain("Spending and saving went $200 past your income");
  });

  it("spending within income but saving past it: the went-past line", () => {
    const html = report(data(1000, [tx("Rent", "NEEDS", 700), tx("To savings", "SAVINGS", 500)]));
    expect(card(html, "Spent")).toBe("$700");
    expect(card(html, "Saved")).toBe("$500 · 50.0%");
    expect(html).toContain("Spending and saving went $200 past your income");
    expect(html).not.toContain("more than your income");
  });
});

describe("with no income, as Home shows nothing to compare against", () => {
  it("the lines are left out rather than printing a share of nothing", () => {
    const html = report(data(0, [tx("Rent", "NEEDS", 100)]));
    expect(card(html, "Spent")).toBe("$100");
    expect(html).not.toMatch(/NaN|Infinity/);
    expect(html).not.toContain("of income, before saving");
    expect(html).not.toContain("past your income");
  });
});

describe("the ledger header gives spent and saved apart", () => {
  it("a Savings row reads as saved, not spent", () => {
    const html = report(data(3150, [tx("Rent share", "NEEDS", 65), tx("To savings", "SAVINGS", 200)]), true);
    const header = html.match(/<h2>Transaction ledger[^<]*<\/h2>/)![0].replace(/&middot;/g, "·");
    expect(header).toContain("$65 spent · $200 saved");
    expect(header).not.toContain("$265");
  });
});
