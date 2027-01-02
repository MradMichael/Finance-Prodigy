// Changing the year plan (docs/plans/year-plan.md, part 5): the order, set amounts and expected pay, from a cycle on or for one
// cycle only. Made-up figures.
import { describe, it, expect } from "vitest";
import { PAYDAY_LOG_FROM_START } from "./localData";
import { asCycleKey, type CycleKey } from "./period";
import type { YearPlan, YearPlanSettings } from "./yearPlan";
import { PAY, amountsSet, keepPlan, movePot, movedSince, removeAmount, setAmount, tidied } from "./yearPlanEdit";

const key = asCycleKey;
const TRIP = "goal:trip", CAR = "goal:car", CARD = "debt:card", GONE = "goal:gone";
const plan = (o: Partial<YearPlanSettings> = {}): YearPlanSettings => ({ living: 700, order: [], ...o });
/** What's in force for a cycle, as the plan reads it. */
const at = (s: YearPlanSettings, what: string, k: string) => {
  const list = what === PAY ? (s.pay ?? []) : (s.amounts ?? []).filter((a) => a.pot === what);
  return [...list].filter((e) => e.from <= k).sort((a, b) => (a.from < b.from ? -1 : 1)).at(-1)?.amount ?? null;
};
const MONTHS = ["2027-01", "2027-02", "2027-03", "2027-04", "2027-05"];
const over = (s: YearPlanSettings, what: string) => MONTHS.map((k) => at(s, what, k));

describe("the order", () => {
  it("moves a pot past its neighbour on the page", () => {
    const shown = [TRIP, CAR, CARD];
    expect(movePot(plan(), shown, CAR, -1).order).toEqual([CAR, TRIP, CARD]);
    expect(movePot(plan({ order: shown }), shown, TRIP, 1).order).toEqual([CAR, TRIP, CARD]);
  });

  it("keeps the place of a pot that isn't on the page, for when it's back", () => {
    const next = movePot(plan({ order: [TRIP, GONE, CAR] }), [TRIP, CAR], CAR, -1).order;
    expect(next).toEqual([CAR, GONE, TRIP]);
  });

  it("the first can't go up, nor the last down", () => {
    const s = plan({ order: [TRIP, CAR] });
    expect(movePot(s, [TRIP, CAR], TRIP, -1)).toBe(s);
    expect(movePot(s, [TRIP, CAR], CAR, 1)).toBe(s);
  });
});

describe.each([["a pot", TRIP], ["expected pay", PAY]])("an amount for %s", (_, what) => {
  const payday = 1;
  it("from a cycle on, until the next one set", () => {
    const s = setAmount(setAmount(plan(), what, key("2027-02"), 300, false, payday), what, key("2027-04"), 450, false, payday);
    expect(over(s, what)).toEqual([null, 300, 300, 450, 450]);
  });

  it("for one cycle only, and then as it was before", () => {
    expect(over(setAmount(plan(), what, key("2027-02"), 300, true, payday), what)).toEqual([null, 300, null, null, null]);
    const s = setAmount(setAmount(plan(), what, key("2027-01"), 200, false, payday), what, key("2027-03"), 0, true, payday);
    expect(over(s, what)).toEqual([200, 200, 0, 200, 200]);
  });

  it("for one cycle, when the next has its own: that one stays", () => {
    const s = setAmount(setAmount(plan(), what, key("2027-03"), 500, false, payday), what, key("2027-02"), 300, true, payday);
    expect(over(s, what)).toEqual([null, 300, 500, 500, 500]);
  });

  it("set again in the same cycle, replaces it", () => {
    const s = setAmount(setAmount(plan(), what, key("2027-02"), 300, true, payday), what, key("2027-02"), 120, false, payday);
    expect(over(s, what)).toEqual([null, 120, 120, 120, 120]);
  });

  it("for one cycle only, over an amount that started there: the amount goes on after it", () => {
    const s = setAmount(setAmount(plan(), what, key("2027-02"), 200, false, payday), what, key("2027-02"), 300, true, payday);
    expect(over(s, what)).toEqual([null, 300, 200, 200, 200]);
  });

  it("is listed once, as from a cycle on or for one only, and removing it puts everything back", () => {
    const first = setAmount(plan(), what, key("2027-01"), 200, false, payday);
    const s = setAmount(first, what, key("2027-03"), 90, true, payday);
    expect(amountsSet(s, what, payday)).toEqual([{ from: "2027-01", amount: 200, only: false }, { from: "2027-03", amount: 90, only: true }]);
    expect(over(removeAmount(s, what, key("2027-03"), payday), what)).toEqual([200, 200, 200, 200, 200]);
    const none = removeAmount(removeAmount(s, what, key("2027-03"), payday), what, key("2027-01"), payday);
    expect(amountsSet(none, what, payday)).toEqual([]);
    expect(none).toEqual(plan());
  });
});

it("one cycle only follows the payday: the next cycle is the one that comes after, whatever its length", () => {
  const payday = [{ fromKey: PAYDAY_LOG_FROM_START, day: 26 }, { fromKey: key("2027-03"), day: 1 }];
  const s = setAmount(plan(), TRIP, key("2027-01"), 300, true, payday);
  expect(amountsSet(s, TRIP, payday)).toEqual([{ from: "2027-01", amount: 300, only: true }]);
});

describe("tidied, before it's saved", () => {
  it("drops what was replaced in cycles now past, and keeps what's in force", () => {
    const s = plan({
      pay: [{ from: key("2026-09"), amount: 1900 }, { from: key("2026-11"), amount: 2100 }, { from: key("2027-04"), amount: 2300 }],
      amounts: [{ pot: TRIP, from: key("2026-10"), amount: 50 }, { pot: TRIP, from: key("2026-11"), amount: null }, { pot: CAR, from: key("2026-12"), amount: 80 }],
    });
    const now = key("2027-01") as CycleKey;
    expect(tidied(s, now)).toEqual(plan({ pay: [{ from: key("2026-11"), amount: 2100 }, { from: key("2027-04"), amount: 2300 }], amounts: [{ pot: CAR, from: key("2026-12"), amount: 80 }] }));
    for (const what of [PAY, TRIP, CAR]) expect(over(tidied(s, now), what)).toEqual(over(s, what));
  });
});

describe("a plan kept, and what moved since (part 6)", () => {
  /** A plan as the page has it, cut to what's read here. */
  const planned = (months: Record<string, string | null>, first = "2027-01", last = "2027-12") =>
    ({ cycles: [{ key: first }, { key: last }], pots: Object.entries(months).map(([k, readyIn]) => ({ key: k, readyIn })) }) as unknown as YearPlan;
  const kept = keepPlan(plan({ order: [TRIP] }), planned({ [TRIP]: "2027-05", [CAR]: null, [CARD]: "2027-08" }), "2027-01-02");
  const moved = (now: YearPlan) => movedSince(kept.kept!, now).map((m) => [m.pot.key, m.then, m.now, m.later]);

  it("remembers the day and each pot's cycle, and changes nothing else", () => {
    expect(kept).toEqual({ living: 700, order: [TRIP], kept: { on: "2027-01-02", until: "2027-12", months: { [TRIP]: "2027-05", [CAR]: null, [CARD]: "2027-08" } } });
  });

  it("nothing moved", () => {
    expect(moved(planned({ [TRIP]: "2027-05", [CAR]: null, [CARD]: "2027-08" }))).toEqual([]);
  });

  it("later, sooner, and out of the year shown", () => {
    expect(moved(planned({ [TRIP]: "2027-06", [CARD]: "2027-07" }))).toEqual([[TRIP, "2027-05", "2027-06", true], [CARD, "2027-08", "2027-07", false]]);
    expect(moved(planned({ [TRIP]: null }))).toEqual([[TRIP, "2027-05", null, true]]);
  });

  it("one that wasn't to be ready that year: the months that come into view aren't a move, a month within it is", () => {
    expect(moved(planned({ [CAR]: "2028-01" }, "2027-03", "2028-02"))).toEqual([]);
    expect(moved(planned({ [CAR]: "2027-11" }))).toEqual([[CAR, null, "2027-11", false]]);
  });

  it("one that's done or gone since says nothing, nor does a new one", () => {
    expect(moved(planned({ "goal:new": "2027-06", [CARD]: "2027-08" }))).toEqual([]);
  });

  it("stays through a change of the plan", () => {
    expect(setAmount(tidied(kept, key("2027-01")), CAR, key("2027-02"), 50, true, 1).kept).toEqual(kept.kept);
  });
});
