// The year plan's sums (docs/plans/year-plan.md). Every figure here is made up.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeDashboard } from "./computeDashboard";
import { suggestedLiving, yearPlan, type YearPlan, type YearPlanSettings } from "./yearPlan";
import { SAFETY_NET, debtPot, goalPot } from "./yearPlanWalk";
import { asCycleKey } from "./period";
import { paydayPlan } from "./paydayPlan";
import { billsThisCycle } from "./billsBeforePayday";
import { debtPaymentsDue } from "./debtPaymentsDue";
import { DEFAULT_DATA, buildDebtPaymentTx, type LocalFinancials, type StoredDebt, type StoredGoal, type StoredRecurring, type StoredTransaction } from "./localData";

let n = 0;
const made = "2026-01-01T00:00:00.000Z";
const tx = (o: Partial<StoredTransaction>): StoredTransaction =>
  ({ id: `y${n++}`, amount: 100, currency: "USD", bucket: "NEEDS", description: "Groceries", category: "groceries", date: "2027-01-01", paymentMethod: "cash", createdAt: "2027-01-01T10:00:00.000Z", ...o }) as StoredTransaction;
const goal = (id: string, targetAmount: number, targetDate: string, o: Partial<StoredGoal> = {}): StoredGoal =>
  ({ id, name: id, emoji: "🎯", targetAmount, currentAmount: 0, openingAmount: 0, currency: "USD", targetDate, createdAt: made, ...o });
const debt = (id: string, openingBalance: number, minPayment: number, o: Partial<StoredDebt> = {}): StoredDebt =>
  ({ id, name: id, balance: openingBalance, openingBalance, apr: 0, minPayment, currency: "USD", createdAt: made, ...o });
const bill = (id: string, amount: number, o: Partial<StoredRecurring> = {}): StoredRecurring =>
  ({ id, name: id, emoji: "🧾", amount, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: "2027-01-05", endDate: null, totalAmount: null, createdAt: made, ...o });
/** $2,000 a month and no safety net target, so a test adds the pots it's about. */
const account = (o: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, income: 2000, lbpRate: 100_000, emergencyFundTargetMonths: 0, ...o }) as LocalFinancials;
const plan = (d: LocalFinancials, o: Partial<YearPlanSettings> = {}): YearPlan => yearPlan(d, computeDashboard(d), { living: 800, order: [], ...o });
const key = asCycleKey;
const readyIn = (p: YearPlan, pot: string) => p.pots.find((x) => x.key === pot)!.readyIn;
const putIn = (p: YearPlan, pot: string) => p.cycles.map((c) => c.pots.find((x) => x.key === pot)?.amount ?? 0);
const on = (iso: string) => vi.setSystemTime(new Date(`${iso}T12:00:00`));

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); on("2027-01-02"); });
afterEach(() => vi.useRealTimers());

describe("a year of cycles", () => {
  /** Rent and a phone $450, a laptop's instalments $100 to April, a loan's minimum $150: $700. Living $800, so $500 a month for the pots. */
  const year = account({
    emergencyFundTargetMonths: 1.8, // 1.8 x the Budget's $1,000 of Needs
    recurring: [bill("Rent", 400), bill("Phone", 50), bill("Laptop", 100, { endDate: "2027-04-30" })],
    debts: [debt("loan", 2400, 150)],
    goals: [goal("trip", 1500, "2027-06-10"), goal("car", 6000, "2028-06-01")],
  });
  const set = { order: [goalPot("trip"), SAFETY_NET, debtPot("loan"), goalPot("car")], amounts: [{ pot: goalPot("trip"), from: key("2027-01"), amount: 300 }] };

  it("splits the pay into fixed payments, living money and what's set aside", () => {
    const [jan] = plan(year, set).cycles;
    expect(jan).toMatchObject({ key: "2027-01", pay: 2000, fixed: 700, living: 800, setAside: 500, spare: 0, short: 0 });
    expect(jan.pots.filter((p) => p.amount > 0).map((p) => [p.key, p.amount, p.balance])).toEqual([[goalPot("trip"), 300, 300], [SAFETY_NET, 200, 200]]);
  });

  it("gives a set amount to its pot, and the rest to the first unfinished pot with none", () => {
    const p = plan(year, set);
    expect(putIn(p, goalPot("trip"))).toEqual([300, 300, 300, 300, 300, 0, 0, 0, 0, 0, 0, 0]);
    expect(putIn(p, SAFETY_NET).slice(0, 7)).toEqual([200, 200, 200, 200, 300, 600, 100]);
  });

  it("moves the money of a payment that ends down the list, and says which ended", () => {
    const p = plan(year, set);
    expect(p.cycles[3]).toMatchObject({ key: "2027-04", fixed: 700, setAside: 500, ending: [{ name: "Laptop", amount: 100 }] });
    expect(p.cycles[4]).toMatchObject({ key: "2027-05", fixed: 600, setAside: 600, ending: [] });
  });

  it("pays a debt on top of its minimum, and its minimum goes to the next pot once it's paid off", () => {
    const p = plan(year, set);
    // Six minimums leave $1,500. July: $150, then the $500 the safety net left. August: $150 and $600, and $100 stays owed.
    expect(putIn(p, debtPot("loan")).slice(5, 10)).toEqual([0, 500, 600, 0, 0]);
    expect(readyIn(p, debtPot("loan"))).toBe("2027-09");
    expect(p.cycles[8]).toMatchObject({ fixed: 550, ending: [{ name: "loan", amount: 150 }] });
    expect(putIn(p, goalPot("car")).slice(8)).toEqual([650, 750, 750, 750]);
  });

  it("says when each pot is ready, and that the year adds up", () => {
    const p = plan(year, set);
    expect(p.pots.map((x) => [x.key, x.readyIn])).toEqual([[goalPot("trip"), "2027-05"], [SAFETY_NET, "2027-07"], [debtPot("loan"), "2027-09"], [goalPot("car"), null]]);
    expect(p.addsUp).toBe(true);
  });

  it("nothing is lost: every cycle's pay is fixed payments, living money, pots and what's spare", () => {
    for (const c of plan(year, set).cycles) {
      expect(c.fixed + c.living + c.setAside + c.spare - c.short).toBeCloseTo(c.pay, 2);
      expect(c.pots.reduce((s, x) => s + x.amount, 0) + c.savedElsewhere).toBeCloseTo(c.setAside, 2);
    }
  });
});

describe("the order", () => {
  const d = account({ emergencyFundTargetMonths: 1, debts: [debt("low", 500, 0, { apr: 5 }), debt("high", 500, 0, { apr: 20 })], goals: [goal("late", 500, "2027-12-01"), goal("soon", 500, "2027-05-01")] });

  it("with none chosen: the safety net, debts from the highest rate, goals by their date", () => {
    expect(plan(d).pots.map((p) => p.key)).toEqual([SAFETY_NET, debtPot("high"), debtPot("low"), goalPot("soon"), goalPot("late")]);
  });

  it("a pot that isn't in it comes after those that are", () => {
    expect(plan(d, { order: [goalPot("late"), debtPot("low")] }).pots.map((p) => p.key)).toEqual([goalPot("late"), debtPot("low"), SAFETY_NET, debtPot("high"), goalPot("soon")]);
  });

  it("a deleted, paused or incomplete goal is left out and named, and one that's back takes its place", () => {
    const order = [goalPot("late"), goalPot("gone"), goalPot("soon")];
    const gone = goal("gone", 300, "2027-09-01");
    const without = { ...d, goals: [goal("late", 500, "2027-12-01", { pausedAt: made }), goal("soon", 500, "2027-05-01"), goal("blank", 1, "2027-08-01", { targetAmount: null })], recentlyDeleted: [{ collection: "goals" as const, key: "gone", deletedAt: made, item: { ...gone } }] };
    const p = plan(without, { order });
    expect(p.leftOut).toEqual([{ name: "blank", why: "missing" }, { name: "late", why: "paused" }, { name: "gone", why: "deleted" }]);
    expect(p.pots[0].key).toBe(goalPot("soon"));
    expect(plan({ ...d, goals: [...d.goals, gone] }, { order }).pots.slice(0, 3).map((x) => x.key)).toEqual(order);
  });
});

describe("amounts that change", () => {
  const d = account({ goals: [goal("trip", 6000, "2028-01-01"), goal("car", 9000, "2029-01-01")] });

  it("a pot's amount from a later cycle, then the plan's again", () => {
    const p = plan(d, { order: [goalPot("car")], amounts: [{ pot: goalPot("trip"), from: key("2027-01"), amount: 100 }, { pot: goalPot("trip"), from: key("2027-03"), amount: 250 }, { pot: goalPot("trip"), from: key("2027-05"), amount: null }] });
    expect(putIn(p, goalPot("trip")).slice(0, 6)).toEqual([100, 100, 250, 250, 0, 0]);
    expect(putIn(p, goalPot("car")).slice(0, 6)).toEqual([1100, 1100, 950, 950, 1200, 1200]);
  });

  it("with an amount on every pot, the rest goes to the first unfinished one, but never to one set to nothing", () => {
    const amounts = [{ pot: goalPot("trip"), from: key("2027-01"), amount: 0 }, { pot: goalPot("car"), from: key("2027-01"), amount: 100 }];
    const p = plan(d, { amounts });
    expect(p.cycles[0].pots.map((x) => [x.key, x.amount])).toEqual([[goalPot("trip"), 0], [goalPot("car"), 1200]]);
    expect(plan(account({ goals: [goal("trip", 6000, "2028-01-01")] }), { amounts }).cycles[0].spare).toBe(1200);
  });

  it("expected pay, for one cycle or from one on", () => {
    const p = plan(d, { pay: [{ from: key("2027-03"), amount: 1500 }, { from: key("2027-04"), amount: null }, { from: key("2027-06"), amount: 2500 }] });
    expect(p.cycles.slice(0, 7).map((c) => c.pay)).toEqual([2000, 2000, 1500, 2000, 2000, 2500, 2500]);
  });
});

describe("a cycle that can't pay for itself", () => {
  it("is short by the amount, puts nothing away, and the year doesn't add up", () => {
    const d = account({ recurring: [bill("University", 1500, { frequency: "yearly", startDate: "2027-04-10" })], goals: [goal("trip", 9000, "2029-01-01")] });
    const p = plan(d);
    expect(p.cycles[3]).toMatchObject({ key: "2027-04", fixed: 1500, short: 300, setAside: 0, spare: 0 });
    expect(p.cycles[4].setAside).toBe(1200);
    expect(p.addsUp).toBe(false);
  });
});

describe("a goal's own date", () => {
  const late = (targetDate: string, targetAmount = 3000) => { const p = plan(account({ goals: [goal("trip", targetAmount, targetDate)] })); return [p.pots[0].readyIn, p.pots[0].late, p.addsUp]; };

  it("is met when it's ready with the pay of a cycle that starts by then", () => {
    expect(late("2027-03-01")).toEqual(["2027-03", false, true]); // $1,200 a month
    expect(late("2027-02-28")).toEqual(["2027-03", true, false]);
  });

  it("isn't judged past the last cycle, and is late when it has passed", () => {
    expect(late("2028-01-01", 50_000)).toEqual([null, false, true]);
    expect(late("2027-12-31", 50_000)).toEqual([null, true, false]);
    expect(late("2026-12-20", 100)).toEqual(["2027-01", true, false]);
  });
});

describe("bills", () => {
  it("weekly bills count each date, and a total stops where it's reached", () => {
    const d = account({ recurring: [bill("Gym", 10, { frequency: "weekly", startDate: "2027-01-04" }), bill("Course", 300, { startDate: "2027-01-10", totalAmount: 700 })] });
    expect(plan(d).cycles.slice(0, 5).map((c) => c.fixed)).toEqual([340, 340, 150, 40, 50]);
    expect(plan(d).cycles[2].ending).toEqual([{ name: "Course", amount: 300 }]);
  });

  it("an unpaid one from before is this cycle's, and one paid early isn't counted again", () => {
    const rent = bill("Rent", 400, { startDate: "2026-12-05" });
    expect(plan(account({ recurring: [rent] })).cycles[0].fixed).toBe(800);
    const paid = ["2026-12-05", "2027-01-05"].map((cycleDate) => tx({ amount: 400, description: "Rent", recurringId: "Rent", cycleDate, date: "2026-12-05" }));
    expect(plan(account({ recurring: [rent], transactions: paid })).cycles.slice(0, 2).map((c) => c.fixed)).toEqual([0, 400]);
  });

  it("under a debt's name pays the debt, in place of its minimum", () => {
    const p = plan(account({ recurring: [bill("Loan", 200)], debts: [debt("d", 500, 150, { name: "loan" })] }), { living: 1800 });
    expect(p.cycles.slice(0, 4).map((c) => [c.fixed, c.debtPayments])).toEqual([[200, 200], [200, 200], [100, 100], [0, 0]]);
    expect(readyIn(p, debtPot("d"))).toBe("2027-03");
  });

  it("with its own goal is paid from the goal, and from pay for what the goal lacks", () => {
    const insurance = bill("Insurance", 600, { frequency: "yearly", startDate: "2027-03-15" });
    const saved = (openingAmount: number) => plan(account({ recurring: [insurance], goals: [goal("g", 600, "2027-03-15", { name: "Insurance", openingAmount })] }), { living: 1900 });
    expect(saved(600 - 250).cycles.slice(0, 4).map((c) => [c.fixed, c.setAside])).toEqual([[0, 100], [0, 100], [50, 0], [0, 0]]);
    expect(saved(600 - 250)).toMatchObject({ addsUp: true, pots: [{ readyIn: "2027-03", late: false }] });
    expect(plan(account({ recurring: [insurance] })).cycles[2].fixed).toBe(600);
  });

  it("with its amount missing is left out and named", () => {
    expect(plan(account({ recurring: [bill("Water", 0, { amount: null })] })).leftOut).toEqual([{ name: "Water", why: "missing" }]);
  });
});

describe("debts", () => {
  it("earn interest each cycle, and this cycle's only when nothing is paid on it yet", () => {
    const d = debt("card", 1200, 100, { apr: 12 });
    const owedAfter = (transactions: StoredTransaction[]) => plan(account({ debts: [d], transactions }), { living: 1900 }).cycles.slice(0, 2).map((c) => c.pots[0].balance);
    expect(owedAfter([])).toEqual([1112, 1023.12]);
    expect(owedAfter([buildDebtPaymentTx(d, 100, "NEEDS", 100_000, { date: "2027-01-02" })])).toEqual([1100, 1011]);
  });

  it("with the rate missing can't be a pot, but its minimum is still paid", () => {
    const p = plan(account({ debts: [debt("loan", 250, 100, { apr: null })] }));
    expect(p.pots).toEqual([]);
    expect(p.leftOut).toEqual([{ name: "loan", why: "missing" }]);
    expect(p.cycles.slice(0, 4).map((c) => c.fixed)).toEqual([100, 100, 50, 0]);
  });
});

describe("this cycle, as it's really going", () => {
  const d = account({
    recurring: [bill("Rent", 400), bill("Phone", 50, { startDate: "2027-01-20" })],
    debts: [debt("loan", 2000, 100)],
    goals: [goal("trip", 1500, "2027-08-01"), goal("car", 9000, "2029-01-01")],
    transactions: [
      tx({ amount: 400, description: "Rent", recurringId: "Rent", cycleDate: "2027-01-05", date: "2027-01-05" }),
      tx({ amount: 250, date: "2027-01-08" }),
      tx({ amount: 120, bucket: "SAVINGS", description: "Goal: trip", goalId: "trip", date: "2027-01-06" }),
      tx({ amount: 30, bucket: "SAVINGS", description: "Savings", date: "2027-01-06" }),
    ],
  });
  beforeEach(() => on("2027-01-10"));

  it("counts what's paid and saved, and what's still to come", () => {
    const p = plan(d, { order: [goalPot("trip"), goalPot("car"), debtPot("loan")], amounts: [{ pot: goalPot("trip"), from: key("2027-01"), amount: 300 }] });
    expect(p.cycles[0]).toMatchObject({ fixed: 550, living: 800, setAside: 650, savedElsewhere: 30 });
    expect(p.cycles[0].pots.slice(0, 2).map((x) => [x.amount, x.balance])).toEqual([[300, 300], [320, 320]]);
    expect(p.now).toEqual({ toPut: [{ key: goalPot("trip"), amount: 180 }, { key: goalPot("car"), amount: 320 }], stillToPut: 500, livingLeft: 550 });
  });

  it("living that goes over leaves less for the pots", () => {
    const over = { ...d, transactions: [...d.transactions, tx({ amount: 650, date: "2027-01-09" })] };
    expect(plan(over).cycles[0]).toMatchObject({ living: 900, setAside: 550 });
    expect(plan(over).now.livingLeft).toBe(0);
  });

  it("a payment past a debt's minimum is put in its pot", () => {
    const paid = { ...d, transactions: [...d.transactions, buildDebtPaymentTx(d.debts[0], 160, "NEEDS", 100_000, { date: "2027-01-07" })] };
    const c = plan(paid, { order: [goalPot("car")] }).cycles[0];
    expect(c.pots.find((x) => x.key === debtPot("loan"))).toMatchObject({ amount: 60, balance: 1840 });
    expect(c.fixed).toBe(550);
  });

  it("a debt payment logged in Savings is a debt payment, not money set aside", () => {
    const paid = { ...d, transactions: [...d.transactions, buildDebtPaymentTx(d.debts[0], 100, "SAVINGS", 100_000, { date: "2027-01-07" })] };
    expect(plan(paid).cycles[0]).toMatchObject({ fixed: 550, setAside: 650, savedElsewhere: 30 });
  });

  it("a goal reached this cycle still shows what went in it", () => {
    const done = { ...d, goals: [goal("trip", 120, "2027-08-01")] };
    expect(plan(done).cycles[0].pots.find((x) => x.key === goalPot("trip"))).toMatchObject({ amount: 120, ready: true });
  });

  it("pay that was typed holds what came in as well, and more coming in than typed counts", () => {
    const gift = (amount: number) => ({ ...d, transactions: [...d.transactions, tx({ bucket: "INCOME", amount, description: "Gift", date: "2027-01-09" })] });
    expect(plan(gift(200)).cycles[0].pay).toBe(2200);
    const pay = [{ from: key("2027-01"), amount: 2500 }];
    expect(plan(gift(200), { pay }).cycles[0].pay).toBe(2500);
    expect(plan(gift(2600), { pay }).cycles[0].pay).toBe(2600);
  });

  it("what's left to spend is the Payday plan's, once it saves what the year plan puts away", () => {
    const over = tx({ amount: 1900, date: "2027-01-09" }); // leaves the cycle short
    for (const data of [d, { ...d, transactions: [...d.transactions, over] }]) {
      const dash = computeDashboard(data), p = plan(data);
      const card = (savingsTarget: number) => paydayPlan({
        income: dash.month.income, spentSoFar: dash.month.needsSpend + dash.month.wantsSpend, savedSoFar: dash.month.savingsContrib, savingsTarget,
        bills: billsThisCycle(data, dash.anchor), debts: debtPaymentsDue(data, dash.anchor), dayOfCycle: 9, daysLeft: 22,
      });
      expect(card(dash.month.savingsContrib + p.now.stillToPut).leftToSpend).toBeCloseTo(p.now.livingLeft + p.cycles[0].spare - p.cycles[0].short, 2);
    }
  });
});

describe("other paydays and currencies", () => {
  it("a payday on the 26th: each bill is in the cycle its day is in", () => {
    const p = plan(account({ cycleStartDay: 26, paydayLog: [{ fromKey: key("1970-01"), day: 26 }], recurring: [bill("Rent", 400, { startDate: "2027-01-25" }), bill("Fees", 90, { frequency: "yearly", startDate: "2027-02-26" })] }));
    expect(p.cycles.slice(0, 3).map((c) => [c.key, c.fixed])).toEqual([["2026-12", 400], ["2027-01", 400], ["2027-02", 490]]);
    expect(new Set(p.cycles.map((c) => c.key)).size).toBe(12);
  });

  it("a moved payday keeps 12 cycles, each with its own pay", () => {
    const p = plan(account({ cycleStartDay: 1, paydayLog: [{ fromKey: key("1970-01"), day: 1 }, { fromKey: key("2027-03"), day: 0 }, { fromKey: key("2027-04"), day: 10 }], recurring: [bill("Rent", 400, { startDate: "2027-01-05" })] }));
    expect(p.cycles.slice(0, 4).map((c) => [c.key, c.pay, c.fixed])).toEqual([["2027-01", 2000, 400], ["2027-02", 2000, 1200], ["2027-04", 2000, 400], ["2027-05", 2000, 400]]);
  });

  it("lira counts at today's rate, set amounts included, and a currency with no rate is left out and named", () => {
    const d = account({
      goals: [goal("lira", 50_000_000, "2028-06-01", { currency: "LBP" }), goal("euro", 500, "2028-07-01", { currency: "EUR" })],
      recurring: [bill("Generator", 10_000_000, { currency: "LBP" }), bill("Hosting", 20, { currency: "GBP" })],
    });
    const p = plan(d, { amounts: [{ pot: goalPot("lira"), from: key("2027-01"), amount: 12_000_000 }], living: 1780 });
    expect(p.cycles[0]).toMatchObject({ fixed: 100, setAside: 120 });
    expect(p.leftOut).toEqual([{ name: "euro", why: "noRate" }, { name: "Hosting", why: "noRate" }]);
  });
});

describe("the living money ESSA suggests", () => {
  const spend = (month: string, amount: number) => [
    tx({ amount, date: `${month}-12` }), tx({ amount: 400, description: "Rent", recurringId: "Rent", date: `${month}-05` }), tx({ amount: 75, description: " RENT ", date: `${month}-06` }),
    tx({ amount: 150, description: "loan", debtId: "loan", date: `${month}-07` }), tx({ amount: 60, bucket: "SAVINGS", date: `${month}-08` }),
  ];
  const d = account({ recurring: [bill("Rent", 400)], debts: [debt("loan", 5000, 150)] });

  it("is the average of the last three finished cycles, without bills, debt payments and savings", () => {
    const transactions = [...spend("2026-09", 5000), ...spend("2026-10", 700), ...spend("2026-11", 800), ...spend("2026-12", 901), ...spend("2027-01", 20)];
    expect(suggestedLiving({ ...d, transactions }, computeDashboard({ ...d, transactions }))).toEqual({ amount: 800, from: "cycles", cycles: 3 });
  });

  it("skips a cycle with nothing logged", () => {
    const transactions = spend("2026-11", 800);
    expect(suggestedLiving({ ...d, transactions }, computeDashboard({ ...d, transactions }))).toEqual({ amount: 800, from: "cycles", cycles: 1 });
  });

  it("with no finished cycle, is the Budget's Needs and Wants less the bills and debt payments", () => {
    expect(suggestedLiving(d, computeDashboard(d))).toEqual({ amount: 1050, from: "budget", cycles: 0 }); // $1,600 less $550
  });

  it("counts the minimum of a debt small enough to clear at once", () => {
    const small = account({ debts: [debt("Card", 400, 100)] });
    expect(suggestedLiving(small, computeDashboard(small))).toEqual({ amount: 1500, from: "budget", cycles: 0 });
  });
});

describe("an account with nothing yet", () => {
  it("gives 12 empty cycles and breaks nothing", () => {
    const empty = { ...DEFAULT_DATA } as LocalFinancials;
    const p = yearPlan(empty, computeDashboard(empty), { living: 0, order: [] });
    expect(p.cycles).toHaveLength(12);
    expect(p).toMatchObject({ pots: [], leftOut: [], addsUp: true });
  });
});
