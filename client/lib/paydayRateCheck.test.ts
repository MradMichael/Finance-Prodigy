// A rate check on payday (owner, 24 Dec 2026: "Continue the improvement"; feature 4 of the ESSA deep dive; plan
// docs/plans/rate-reminders.md, part 2). Which of your rates Home asks about in the first days of a cycle.
import { describe, it, expect } from "vitest";
import { ratesToCheck, rateQuestion } from "./paydayRateCheck";
import { DEFAULT_DATA, addCurrency, type LocalFinancials } from "./localData";

const d = (o: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, income: 2000, lbpRate: 89_500, ...o }) as LocalFinancials;

describe("the rates Home asks about on payday", () => {
  it("asks about the lira rate on payday when it wasn't checked since the cycle began", () => {
    const r = ratesToCheck(d({ lbpRateUpdatedAt: new Date(2026, 10, 20).toISOString() }), new Date(2026, 11, 1, 9));
    expect(r).toEqual([{ code: "LBP", rate: 89_500 }]);
  });

  it("and each added currency too, in the order added", () => {
    const withEur = addCurrency(d({ lbpRateUpdatedAt: new Date(2026, 10, 20).toISOString() }), "EUR", 0.92, new Date(2026, 10, 2));
    expect(ratesToCheck(withEur, new Date(2026, 11, 1, 9)).map((x) => x.code)).toEqual(["LBP", "EUR"]);
  });

  it("not a rate already checked since payday", () => {
    expect(ratesToCheck(d({ lbpRateUpdatedAt: new Date(2026, 11, 1, 8).toISOString() }), new Date(2026, 11, 1, 9))).toEqual([]);
  });

  it("only in the first week of the cycle", () => {
    const x = d({ lbpRateUpdatedAt: new Date(2026, 10, 20).toISOString() });
    expect(ratesToCheck(x, new Date(2026, 11, 7, 9))).toHaveLength(1);
    expect(ratesToCheck(x, new Date(2026, 11, 8, 9))).toEqual([]);
  });

  it("not with no income set, since there's no payday to plan", () => {
    expect(ratesToCheck(d({ income: 0 }), new Date(2026, 11, 1, 9))).toEqual([]);
  });

  it("follows the payday set in Setup", () => {
    const x = d({ cycleStartDay: 26, lbpRateUpdatedAt: new Date(2026, 11, 1).toISOString() });
    expect(ratesToCheck(x, new Date(2026, 11, 26, 9))).toHaveLength(1);
    expect(ratesToCheck(x, new Date(2026, 11, 2, 9))).toEqual([]);
  });
});

describe("the question", () => {
  it("names the rate as you typed it", () => {
    expect(rateQuestion({ code: "LBP", rate: 89_500 })).toBe("Is the lira rate still L£89,500 per $1?");
    expect(rateQuestion({ code: "EUR", rate: 0.92 })).toBe("Is the EUR rate still 0.92 per $1?");
  });
});
