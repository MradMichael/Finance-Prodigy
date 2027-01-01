// Phase 9-N, the byte-identical proof (plan "ESSA beyond two currencies": "A USD/LBP account must be byte-identical").
// Every figure a mixed USD/LBP account shows (dashboard, each monthly report, the printed report, the usual month,
// each tracked balance, the trip views) is serialized and compared with golden-9n.json, written from the code
// BEFORE phase 2 (commit on s72/9n-2-converter, on top of phase 1) in each of CI's three zones. Phases 2 and 3 must
// leave every byte as it was. To rewrite the file (only on purpose, and say so in the PR):
//   for z in UTC Asia/Beirut America/Los_Angeles; do GOLDEN_9N_WRITE=1 TZ=$z npx vitest run lib/golden-9n.test.ts; done
// Perturbation: change any LBP conversion (e.g. makeToUSDOn reading the live rate instead of the day's) and this fails.
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_DATA, migrateFinancials, type LocalFinancials } from "./localData";
import { computeDashboard, trackedBalanceNowOf } from "./computeDashboard";
import { buildMonthlyReport, reportPeriods } from "./monthlyReport";
import { buildReportHtml } from "./printReport";
import { usualMonth } from "./usualMonth";
import { tripActual, tripCategoryView, tripExchangeCost } from "./trips";

const FILE = join(__dirname, "golden-9n.json");
const NOW = "2026-12-12T10:00:00.000Z";
const at = (day: string, h = "09") => `${day}T${h}:00:00.000Z`;

function fixture(): LocalFinancials {
  const tx = (id: string, day: string, amount: number, currency: "USD" | "LBP", bucket: string, category: string, extra: Record<string, unknown> = {}) => ({
    id, amount, currency, bucket, category, description: `${category} ${id}`, date: day, createdAt: at(day), paymentMethod: "cash", type: bucket === "INCOME" ? "INCOME" : "EXPENSE",
    ...(currency === "LBP" ? { lbpRateAtEntry: 89500 } : {}), ...extra,
  });
  const raw = {
    ...JSON.parse(JSON.stringify(DEFAULT_DATA)),
    schemaVersion: 14,
    userName: "Golden",
    income: 2400,
    cycleStartDay: 27,
    lbpRate: 89900,
    lbpRateUpdatedAt: at("2026-12-05"),
    lbpRateHistory: [{ ym: "2026-08", value: 89500 }, { ym: "2026-10", value: 89600 }],
    lbpRateLog: [
      { from: "2026-08-27", value: 89500 },
      { from: "2026-10-27", value: 89600, at: at("2026-10-27") },
      { from: "2026-11-15", value: 89750, at: at("2026-11-15") },
      { from: "2026-12-05", value: 89900, at: at("2026-12-05") },
    ],
    emergencyFundBalance: 800,
    emergencyFundOpeningBalance: 800,
    transactions: [
      tx("u1", "2026-09-03", 54.2, "USD", "NEEDS", "groceries"),
      tx("l1", "2026-09-10", 1_790_000, "LBP", "WANTS", "dining"),
      tx("u2", "2026-10-02", 120, "USD", "NEEDS", "utilities"),
      tx("l2", "2026-10-28", 4_480_000, "LBP", "NEEDS", "groceries"),
      tx("l3", "2026-11-16", 897_500, "LBP", "WANTS", "dining"),
      tx("u3", "2026-11-20", 300, "USD", "SAVINGS", "savings"),
      tx("i1", "2026-11-27", 2400, "USD", "INCOME", "salary"),
      tx("l4", "2026-12-06", 2_697_000, "LBP", "WANTS", "shopping"),
      tx("u4", "2026-12-08", 18.75, "USD", "WANTS", "dining"),
      tx("t1", "2026-12-01", 1_348_500, "LBP", "WANTS", "travel", { tripId: "trip1" }),
      tx("x1", "2026-11-30", 108.7, "USD", "WANTS", "travel", { tripId: "trip1", fx: { code: "EUR", amount: 100, kind: "exchange" } }),
      tx("d1", "2026-12-03", 25, "USD", "WANTS", "dining", { deletedAt: at("2026-12-04") }),
    ],
    recurring: [
      { id: "r1", name: "Gym", emoji: "🏋", amount: 30, currency: "USD", frequency: "monthly", bucket: "WANTS", category: "fitness", startDate: "2026-08-01", endDate: null, totalAmount: null, createdAt: at("2026-08-01") },
      { id: "r2", name: "Generator", emoji: "⚡", amount: 4_500_000, currency: "LBP", frequency: "monthly", bucket: "NEEDS", category: "utilities", startDate: "2026-08-01", endDate: null, totalAmount: null, createdAt: at("2026-08-01") },
    ],
    debts: [
      { id: "db1", name: "Loan from Rami", balance: 22_375_000, apr: 0, minPayment: 4_475_000, currency: "LBP", createdAt: at("2026-09-01"), openingBalance: 22_375_000 },
      { id: "db2", name: "Card", balance: 640, apr: 22, minPayment: 40, currency: "USD", createdAt: at("2026-09-01"), openingBalance: 640 },
    ],
    goals: [
      { id: "g1", name: "Laptop", emoji: "💻", targetAmount: 1500, currentAmount: 300, openingAmount: 300, currency: "USD", targetDate: "2027-06-01", createdAt: at("2026-09-01") },
      { id: "g2", name: "Lira jar", emoji: "🫙", targetAmount: 89_500_000, currentAmount: 8_950_000, openingAmount: 8_950_000, currency: "LBP", targetDate: "2027-03-01", createdAt: at("2026-09-01") },
    ],
    assets: [
      { id: "a1", name: "Car", value: 6000, currency: "USD", createdAt: at("2026-09-01") },
      { id: "a2", name: "Lira cash", value: 17_900_000, currency: "LBP", createdAt: at("2026-09-01") },
    ],
    trackedBalances: [
      { id: "tb1", name: "Wallet LBP", paymentMethod: "cash", startingBalance: 9_000_000, startingDate: "2026-10-01", currency: "LBP" },
      { id: "tb2", name: "Wallet USD", paymentMethod: "cash", startingBalance: 400, startingDate: "2026-10-01", currency: "USD" },
    ],
    trips: [
      { id: "trip1", name: "Lisbon", startDate: "2026-11-30", endDate: "2026-12-04", budgetUSD: 600, createdAt: at("2026-11-01"), updatedAt: at("2026-11-01") },
    ],
    foreignEntries: [
      { id: "fe1", kind: "spend", code: "EUR", amount: 40, date: "2026-12-02", description: "Dinner", category: "dining", tripId: "trip1", createdAt: at("2026-12-02"), updatedAt: at("2026-12-02") },
    ],
  };
  delete raw.currencies;
  delete raw.rates;
  return migrateFinancials(raw);
}

function figures(): Record<string, unknown> {
  const data = fixture();
  const now = new Date(NOW);
  const dash = computeDashboard(data);
  const trip = data.trips![0];
  // Net worth breakdown (owner, 2026-12-12): netWorth.breakdown is ADDED after the golden copy, so it is held out of the
  // comparison; the card's totals it adds up to stay in it (and net-worth-breakdown.test.ts pins the list).
  // Cash below zero (24 Dec 2026, docs/plans/cash-recount.md): Wallet's -L£423,000 cash leaves net worth, so in each
  // zone liabilities 894 -> 889 and the total 8758 -> 8762 (the net worth card and trend point with it).
  // Rate gain or loss (owner, 24 Dec 2026; docs/plans/rate-gain-loss.md): netWorth.rateChange is added after it too, and
  // lib/rateGainLoss.test.tsx pins it.
  // Bills in the budget forecast (30 Dec 2026, docs/plans/bills-not-daily.md): the generator and the gym still due are in
  // projectedPct, one date each, so in each zone Needs 0 -> 1 and Wants 9 -> 10. Nothing else moved.
  // Debts in the budget forecast (31 Dec 2026, docs/plans/debts-in-forecast.md): the $50 still due on Rami's loan is in
  // projectedPct, so in each zone Needs 1 -> 2. The card has no payment yet, so it's in neither. Nothing else moved.
  // Savings counted once (31 Dec 2026, docs/plans/savings-counted-once.md): the savings line says what's met so far, "0%
  // of this cycle's savings target met so far.", where it said "On pace for 0%". Nothing else moved.
  const { breakdown: _breakdown, rateChange: _rateChange, ...netWorth } = dash.netWorth;
  return {
    dashboard: { ...dash, netWorth },
    monthly: reportPeriods(data, now).map((k) => buildMonthlyReport(data, k, now)),
    print: buildReportHtml("Golden", data, dash, { detailed: true }),
    usual: usualMonth(data, now),
    tracked: data.trackedBalances.map((tb) => trackedBalanceNowOf(tb, data)),
    trip: { actual: tripActual(data, trip), view: tripCategoryView(data, trip), exchanges: tripExchangeCost(data, trip) },
  };
}

describe("9-N: a USD/LBP account is byte-identical", () => {
  afterEach(() => { vi.useRealTimers(); });
  it(`every figure matches the golden copy for this zone (${process.env.TZ ?? "unset"})`, () => {
    vi.useFakeTimers({ now: new Date(NOW) });
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const got = JSON.parse(JSON.stringify(figures()));
    const golden: Record<string, unknown> = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {};
    if (process.env.GOLDEN_9N_WRITE === "1") {
      golden[zone] = got;
      writeFileSync(FILE, JSON.stringify(golden, null, 1) + "\n");
    }
    expect(golden[zone], `no golden copy for ${zone}`).toBeDefined();
    expect(got).toEqual(golden[zone]);
  });
});
