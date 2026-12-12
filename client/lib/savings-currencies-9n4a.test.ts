// Phase 9-N, phase 4a (plan "ESSA beyond two currencies", owner: "Start phase 4"): savings in a third currency. A
// currency is added with a rate (typed either way round), its rate can be changed or confirmed, accounts, assets and
// goals can be held in it at today's rate, "Cash & assets, by currency" shows it, and two devices merge the list and
// the rates by code and day. An account that adds nothing sees no change (the golden-9n test holds that for whole
// screens; the cases at the end here pin the pieces).
// Perturbations (each turns a test here red): the rate typed as dollars per unit isn't inverted; a duplicate or
// non-ISO code is accepted; the first rate doesn't cover the days before it; a rate edit doesn't stamp editedAt (or a
// confirm does); holdings leave the third currency out of the total; the merge keeps this device's live rate when the
// other device's edit is later; the merge drops a day only one side logged; fmtCur shows a euro amount as dollars.
import { describe, it, expect } from "vitest";
import {
  DEFAULT_DATA, migrateFinancials, ratePerUSDFrom, ledgerCodes, addCurrency, addCurrencyProblem, setCurrencyRate,
  confirmCurrencyRate, liveRateFor, rateOnFor, toUSDOn, makeToUSDLive, recordRateEdit,
  type Currency, type LocalFinancials, type StoredAsset, type StoredGoal, type TrackedBalance,
} from "./localData";
import { computeHoldingsByCurrency } from "./computeDashboard";
import { mergeFinancials } from "./syncMerge";
import { CURRENCY_FROM_START } from "./currencyBook";
import { fmtCur } from "../components/screens/shared";

const NOW = new Date(2026, 11, 12, 10, 0, 0); // 12 Dec 2026, 10:00 local
const LATER = new Date(2026, 11, 14, 9, 0, 0); // 14 Dec 2026, 09:00 local
const EUR = "EUR" as Currency;

function data(over: Partial<LocalFinancials> = {}): LocalFinancials {
  return migrateFinancials({
    ...JSON.parse(JSON.stringify(DEFAULT_DATA)),
    lbpRate: 89500,
    lbpRateLog: [{ from: "2026-01-01", value: 89500 }],
    ...over,
  });
}

const asset = (id: string, value: number, currency: string): StoredAsset =>
  ({ id, name: id, value, currency: currency as Currency, createdAt: "2026-12-12T08:00:00.000Z" });
const goal = (id: string, opening: number, currency: string): StoredGoal =>
  ({ id, name: id, emoji: "🎯", targetAmount: 10_000, currentAmount: opening, openingAmount: opening, currency: currency as Currency, targetDate: "2027-12-01", createdAt: "2026-12-12T08:00:00.000Z" } as StoredGoal);
const balance = (id: string, starting: number, currency: string): TrackedBalance =>
  ({ id, name: id, paymentMethod: "other", startingBalance: starting, startingDate: "2026-12-12", currency: currency as Currency, createdAt: "2026-12-12T08:00:00.000Z" } as TrackedBalance);

describe("9-N phase 4a: a rate typed either way round", () => {
  it("0.92 euros per dollar is stored as 0.92", () => {
    expect(ratePerUSDFrom(0.92, "perUSD")).toBe(0.92);
  });
  it("1.087 dollars per euro is stored as 1 / 1.087 euros per dollar", () => {
    expect(ratePerUSDFrom(1.087, "usdPer")).toBeCloseTo(1 / 1.087, 12);
  });
  it("zero, negative or not a number gives no rate", () => {
    expect(ratePerUSDFrom(0, "perUSD")).toBeNull();
    expect(ratePerUSDFrom(-1, "usdPer")).toBeNull();
    expect(ratePerUSDFrom(Number.NaN, "perUSD")).toBeNull();
  });
});

describe("9-N phase 4a: adding a currency", () => {
  it("adds EUR as a ledger currency with its rate, live and logged", () => {
    const d = addCurrency(data(), "EUR", 0.92, NOW);
    const entry = d.currencies?.find((c) => c.code === "EUR");
    expect(entry).toMatchObject({ code: "EUR", kind: "iso", role: "ledger", symbol: "€", decimals: 2, addedAt: "2026-12-12" });
    expect(d.rates?.EUR?.live).toBe(0.92);
    expect(d.rates?.EUR?.updatedAt).toBe(NOW.toISOString());
    expect(d.rates?.EUR?.editedAt).toBe(NOW.toISOString());
    expect(liveRateFor(d, "EUR")).toBe(0.92);
  });
  it("the first rate covers the days before it too, so a balance dated last month is priced, not left out", () => {
    const d = addCurrency(data(), "EUR", 0.92, NOW);
    expect(d.rates?.EUR?.log).toEqual([{ from: CURRENCY_FROM_START, value: 0.92, at: NOW.toISOString() }]);
    expect(rateOnFor(d, "EUR", "2026-11-03")).toBe(0.92);
    expect(toUSDOn(d, 92, "EUR", "2026-11-03")).toBeCloseTo(100, 10);
  });
  it("takes the code in any case and with spaces around it", () => {
    const d = addCurrency(data(), " eur ", 0.92, NOW);
    expect(d.currencies?.map((c) => c.code)).toContain("EUR");
    expect(d.rates?.EUR?.live).toBe(0.92);
  });
  it("lists ledger currencies USD, LBP, then the added ones in the order added", () => {
    let d = addCurrency(data(), "EUR", 0.92, NOW);
    d = addCurrency(d, "AED", 3.6725, LATER);
    expect(ledgerCodes(d)).toEqual(["USD", "LBP", "EUR", "AED"]);
    expect(ledgerCodes(data())).toEqual(["USD", "LBP"]);
  });
  it("a code already on a foreign cash sheet becomes a ledger currency and keeps its first day", () => {
    const base = data({ foreignEntries: [{ id: "f1", kind: "spend", code: "EUR", amount: 50, date: "2026-06-01", description: "cash", createdAt: "2026-06-01T08:00:00.000Z", updatedAt: "2026-06-01T08:00:00.000Z" }] as LocalFinancials["foreignEntries"] });
    expect(base.currencies?.find((c) => c.code === "EUR")?.role).toBe("cash");
    const d = addCurrency(base, "EUR", 0.92, NOW);
    const eur = d.currencies?.filter((c) => c.code === "EUR") ?? [];
    expect(eur).toHaveLength(1);
    expect(eur[0]).toMatchObject({ role: "ledger", addedAt: "2026-06-01" });
    expect(ledgerCodes(d)).toEqual(["USD", "LBP", "EUR"]);
  });
  it("refuses a code that isn't a currency, one already a ledger currency, and a rate outside its range", () => {
    const d = addCurrency(data(), "EUR", 0.92, NOW);
    expect(addCurrencyProblem(d, "XYZ1", 1)).toBe("code");
    expect(addCurrencyProblem(d, "LOLLARS", 1)).toBe("code"); // custom codes are phase 7
    expect(addCurrencyProblem(d, "eur", 0.9)).toBe("listed");
    expect(addCurrencyProblem(d, "USD", 1)).toBe("listed");
    expect(addCurrencyProblem(d, "LBP", 89500)).toBe("listed");
    expect(addCurrencyProblem(d, "GBP", null)).toBe("rate");
    expect(addCurrencyProblem(d, "GBP", 0)).toBe("rate");
    expect(addCurrencyProblem(d, "GBP", 20_000_000)).toBe("rate");
    expect(addCurrencyProblem(d, "GBP", 0.79)).toBeNull();
  });
  it("a refused add changes nothing", () => {
    const d = addCurrency(data(), "EUR", 0.92, NOW);
    expect(addCurrency(d, "EUR", 0.5, LATER)).toBe(d);
    expect(addCurrency(d, "XYZ1", 1, LATER)).toBe(d);
  });
});

describe("9-N phase 4a: changing and confirming a rate", () => {
  it("an edit sets the live rate and both stamps, and logs it from its own day", () => {
    const d = setCurrencyRate(addCurrency(data(), "EUR", 0.92, NOW), "EUR", 0.95, LATER);
    expect(d.rates?.EUR).toMatchObject({ live: 0.95, updatedAt: LATER.toISOString(), editedAt: LATER.toISOString() });
    expect(d.rates?.EUR?.log.map((e) => [e.from, e.value])).toEqual([[CURRENCY_FROM_START, 0.92], ["2026-12-14", 0.95]]);
    expect(rateOnFor(d, "EUR", "2026-12-13")).toBe(0.92); // money that moved before keeps its own day's rate
    expect(rateOnFor(d, "EUR", "2026-12-14")).toBe(0.95);
  });
  it("a second edit the same day replaces that day's entry only", () => {
    let d = setCurrencyRate(addCurrency(data(), "EUR", 0.92, NOW), "EUR", 0.95, LATER);
    d = setCurrencyRate(d, "EUR", 0.96, new Date(2026, 11, 14, 18, 0, 0));
    expect(d.rates?.EUR?.log.map((e) => [e.from, e.value])).toEqual([[CURRENCY_FROM_START, 0.92], ["2026-12-14", 0.96]]);
  });
  it("a rate outside its range, or for a currency not added, changes nothing", () => {
    const d = addCurrency(data(), "EUR", 0.92, NOW);
    expect(setCurrencyRate(d, "EUR", 0, LATER)).toBe(d);
    expect(setCurrencyRate(d, "EUR", 20_000_000, LATER)).toBe(d);
    expect(setCurrencyRate(d, "GBP", 0.79, LATER)).toBe(d);
  });
  it("LBP goes through the lira's own edit, exactly as the rate box does", () => {
    const d = data();
    expect(setCurrencyRate(d, "LBP", 90_000, LATER)).toEqual(recordRateEdit(d, 90_000, LATER));
  });
  it("a confirm moves the check time only: the rate, the log and the edit time stay", () => {
    const d = addCurrency(data(), "EUR", 0.92, NOW);
    const c = confirmCurrencyRate(d, "EUR", LATER);
    expect(c.rates?.EUR).toEqual({ ...d.rates?.EUR, updatedAt: LATER.toISOString() });
  });
});

describe("9-N phase 4a: savings in euros, at today's rate", () => {
  const withEur = (over: Partial<LocalFinancials>) => addCurrency(data(over), "EUR", 0.92, NOW);
  it("an asset, a tracked balance and a goal in euros each show in 'by currency', and in the total", () => {
    const d = withEur({ assets: [asset("car", 1000, "USD"), asset("savings", 4600, "EUR")], goals: [goal("trip", 920, "EUR")], trackedBalances: [balance("wise", 460, "EUR")] });
    const h = computeHoldingsByCurrency(d, 89500);
    expect(h.usdAssets).toBe(1000);
    expect(h.others).toHaveLength(1);
    expect(h.others[0].code).toBe("EUR");
    expect(h.others[0].native).toBeCloseTo(5980, 6);
    expect(h.others[0].usd).toBeCloseTo(6500, 6);
    expect(h.holdingsTotalUSD).toBeCloseTo(7500, 6);
  });
  it("the same euro asset counts in net worth's converter at today's rate, not one-for-one", () => {
    const d = withEur({});
    expect(makeToUSDLive(d)(4600, "EUR")).toBeCloseTo(5000, 8);
  });
  it("a currency with no rate is left out of 'by currency' and its total, never priced at 89,500 or one-for-one", () => {
    const d = data({ assets: [asset("car", 1000, "USD"), asset("chf", 900, "CHF")] });
    const h = computeHoldingsByCurrency(d, 89500);
    expect(h.others).toEqual([]);
    expect(h.holdingsTotalUSD).toBe(1000);
  });
  it("an account in USD and LBP only gives exactly what it gave before, with no other currencies", () => {
    const d = data({ assets: [asset("car", 1000, "USD"), asset("cash", 895_000, "LBP")] });
    expect(computeHoldingsByCurrency(d, 89500)).toEqual({ usdAssets: 1000, lbpAssets: 895_000, others: [], holdingsTotalUSD: 1010 });
  });
});

describe("9-N phase 4a: a third currency's amounts read in its own symbol", () => {
  it("€4,600.00, ¥12,000, KWD 30.500; USD and LBP exactly as before", () => {
    expect(fmtCur(4600, EUR)).toBe("€4,600.00");
    expect(fmtCur(-12.5, EUR)).toBe("-€12.50");
    expect(fmtCur(12000, "JPY" as Currency)).toBe("¥12,000");
    expect(fmtCur(30.5, "KWD" as Currency)).toBe("KWD 30.500");
    expect(fmtCur(2336.78, "USD")).toBe("$2,336.78");
    expect(fmtCur(-2336.78, "USD")).toBe("-$2,336.78");
    expect(fmtCur(895000, "LBP")).toBe("L£895,000");
  });
});

describe("9-N phase 4a: two devices' currencies and rates merge by code and day", () => {
  const phone = setCurrencyRate(addCurrency(data(), "EUR", 0.92, NOW), "EUR", 0.95, LATER); // edited on the 14th
  const laptop = addCurrency(data(), "EUR", 0.93, new Date(2026, 11, 13, 9, 0, 0)); // added on the 13th
  it("a currency on one device only is kept, with its rate", () => {
    const merged = mergeFinancials(data(), addCurrency(data(), "AED", 3.6725, NOW), NOW).data;
    expect(merged.currencies?.map((c) => c.code)).toContain("AED");
    expect(merged.rates?.AED?.live).toBe(3.6725);
  });
  it("the later edit's live rate wins, whichever side it's on", () => {
    expect(mergeFinancials(phone, laptop, LATER).data.rates?.EUR?.live).toBe(0.95);
    expect(mergeFinancials(laptop, phone, LATER).data.rates?.EUR?.live).toBe(0.95);
  });
  it("a confirm on one device doesn't beat a real edit made earlier on the other", () => {
    const confirmedLater = confirmCurrencyRate(laptop, "EUR", new Date(2026, 11, 15, 9, 0, 0));
    const m = mergeFinancials(confirmedLater, phone, LATER).data.rates?.EUR;
    expect(m?.live).toBe(0.95);
    expect(m?.updatedAt).toBe(new Date(2026, 11, 15, 9, 0, 0).toISOString()); // the latest check still quiets the warning
  });
  it("log entries merge by day: each day either side logged is kept, a day both logged goes to the later edit", () => {
    const m = mergeFinancials(phone, laptop, LATER).data.rates?.EUR?.log.map((e) => [e.from, e.value]);
    expect(m).toEqual([[CURRENCY_FROM_START, 0.93], ["2026-12-14", 0.95]]);
  });
  it("both devices end up with the same copy", () => {
    const a = mergeFinancials(phone, laptop, LATER).data;
    const b = mergeFinancials(laptop, phone, LATER).data;
    expect(a.rates?.EUR).toEqual(b.rates?.EUR);
    expect(a.currencies?.find((c) => c.code === "EUR")).toEqual(b.currencies?.find((c) => c.code === "EUR"));
  });
  it("a code listed as cash on one side and ledger on the other is a ledger currency, from its earlier day", () => {
    const cash = data({ foreignEntries: [{ id: "f1", kind: "spend", code: "EUR", amount: 50, date: "2026-06-01", description: "cash", createdAt: "2026-06-01T08:00:00.000Z", updatedAt: "2026-06-01T08:00:00.000Z" }] as LocalFinancials["foreignEntries"] });
    const m = mergeFinancials(cash, laptop, LATER).data.currencies?.filter((c) => c.code === "EUR") ?? [];
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ role: "ledger", addedAt: "2026-06-01" });
  });
});
