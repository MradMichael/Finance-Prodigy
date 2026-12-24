// Payday exchange plan (owner, 24 Dec 2026: "Continue the improvement"; feature 2 of the ESSA deep dive; plan
// docs/plans/payday-exchange.md). On payday, how many dollars to change into lira for the lira bills still due before
// the next payday, less the lira cash you already hold, at your typed rate. Rounded up to a whole dollar.
import { describe, it, expect } from "vitest";
import { exchangePlan, exchangeLine } from "./paydayExchange";

describe("the payday exchange plan", () => {
  it("lira bills less the lira on hand, at your rate, rounded up to a whole dollar", () => {
    expect(exchangePlan({ liraBills: [4_500_000, 9_000_000], liraOnHand: 2_000_000, rate: 89_500 }))
      .toEqual({ liraNeeded: 13_500_000, liraOnHand: 2_000_000, dollars: 129 }); // 11,500,000 / 89,500 = 128.49
  });

  it("nothing to change when the lira on hand covers the bills", () => {
    expect(exchangePlan({ liraBills: [1_000_000], liraOnHand: 3_000_000, rate: 89_500 })).toBeNull();
  });

  it("nothing without lira bills or a rate", () => {
    expect(exchangePlan({ liraBills: [], liraOnHand: 0, rate: 89_500 })).toBeNull();
    expect(exchangePlan({ liraBills: [1_000_000], liraOnHand: 0, rate: 0 })).toBeNull();
  });

  it("lira cash below zero counts as none", () => {
    expect(exchangePlan({ liraBills: [895_000], liraOnHand: -500_000, rate: 89_500 })!.dollars).toBe(10);
  });

  it("says it in one line", () => {
    expect(exchangeLine({ liraNeeded: 13_500_000, liraOnHand: 2_000_000, dollars: 129 }, 89_500))
      .toBe("Lira bills before payday come to L£13,500,000. With L£2,000,000 on hand, change about $129 at L£89,500.");
    expect(exchangeLine({ liraNeeded: 895_000, liraOnHand: 0, dollars: 10 }, 89_500))
      .toBe("Lira bills before payday come to L£895,000. Change about $10 at L£89,500.");
  });
});
