// Money you lent (owner, 21 Dec 2026: "Build everything till the end"; plan docs/plans/money-lent.md).
import { describe, it, expect } from "vitest";
import { buildLent, addLent, lentRepaid, lentOwed, lentStatus, addRepayment, closeLent, reopenLent, deleteLent, lentTotals, type StoredLent } from "./lent";
import { DEFAULT_DATA, makeToUSDLive, type LocalFinancials } from "./localData";

const NOW = new Date("2026-12-21T10:00:00.000Z");
const loan = (o: Partial<StoredLent> = {}): StoredLent => ({
  id: "l1", person: "Rami", amount: 200, currency: "USD", date: "2026-12-01", repayments: [], createdAt: "2026-12-01T09:00:00.000Z", ...o,
});
const data = (moneyLent: StoredLent[], extra: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, lbpRate: 89500, moneyLent, ...extra }) as LocalFinancials;

describe("a loan's figures", () => {
  it("repaid adds up the repayments; owed is the rest", () => {
    const l = loan({ repayments: [{ id: "p1", amount: 50, date: "2026-12-05" }, { id: "p2", amount: 30.5, date: "2026-12-10" }] });
    expect(lentRepaid(l)).toBe(80.5);
    expect(lentOwed(l)).toBe(119.5);
  });

  it("a missing amount owes nothing known", () => {
    expect(lentOwed(loan({ amount: null }))).toBeNull();
  });

  it("status: open, paid back once nothing is owed, closed when closed with some still owed", () => {
    expect(lentStatus(loan())).toBe("open");
    expect(lentStatus(loan({ repayments: [{ id: "p", amount: 200, date: "2026-12-09" }] }))).toBe("paid_back");
    expect(lentStatus(loan({ closedAt: "2026-12-20T00:00:00.000Z" }))).toBe("closed");
  });
});

describe("changes", () => {
  it("a new loan is built with its person trimmed, its rate for lira, no repayments and an edit stamp", () => {
    const l = buildLent({ person: "  Maya ", amount: 1790000, currency: "LBP", date: "2026-12-20", note: "Taxi" }, 89500, NOW);
    expect(l).toMatchObject({ person: "Maya", amount: 1790000, currency: "LBP", lbpRateAtEntry: 89500, date: "2026-12-20", note: "Taxi", repayments: [], updatedAt: NOW.toISOString() });
    const d = addLent(data([]), l);
    expect(d.moneyLent).toEqual([l]);
  });

  it("a repayment is added and the loan is stamped as edited", () => {
    const r = addRepayment(data([loan()]), "l1", { amount: 75, date: "2026-12-15" }, NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const l = r.data.moneyLent![0];
    expect(l.repayments).toHaveLength(1);
    expect(l.repayments[0]).toMatchObject({ amount: 75, date: "2026-12-15" });
    expect(l.updatedAt).toBe(NOW.toISOString());
  });

  it("a repayment of more than what's owed, of zero, or to no such loan, is refused", () => {
    const d = data([loan({ repayments: [{ id: "p", amount: 150, date: "2026-12-05" }] })]);
    expect(addRepayment(d, "l1", { amount: 50.01, date: "2026-12-15" }, NOW)).toEqual({ ok: false, reason: "more_than_owed" });
    expect(addRepayment(d, "l1", { amount: 0, date: "2026-12-15" }, NOW)).toEqual({ ok: false, reason: "not_positive" });
    expect(addRepayment(d, "nope", { amount: 10, date: "2026-12-15" }, NOW)).toEqual({ ok: false, reason: "not_found" });
    expect(addRepayment(d, "l1", { amount: 50, date: "2026-12-15" }, NOW).ok).toBe(true);
  });

  it("close and reopen", () => {
    const closed = closeLent(data([loan()]), "l1", NOW);
    expect(closed.moneyLent![0].closedAt).toBe(NOW.toISOString());
    const reopened = reopenLent(closed, "l1", NOW);
    expect(reopened.moneyLent![0].closedAt).toBeUndefined();
    expect(lentStatus(reopened.moneyLent![0])).toBe("open");
  });

  it("delete removes it and records the deletion, so another device can't bring it back", () => {
    const d = deleteLent(data([loan(), loan({ id: "l2", person: "Joe" })]), "l1", NOW);
    expect(d.moneyLent!.map((l) => l.id)).toEqual(["l2"]);
    expect(d.deletedKeys?.moneyLent?.map((t) => t.key)).toEqual(["l1"]);
  });
});

describe("the total owed to you", () => {
  it("adds what's still owed on open loans, in dollars, lira at the current rate; paid back and closed ones aren't counted", () => {
    const d = data([
      loan(),
      loan({ id: "l2", person: "Maya", amount: 8950000, currency: "LBP", repayments: [{ id: "p", amount: 4475000, date: "2026-12-10" }] }),
      loan({ id: "l3", person: "Joe", repayments: [{ id: "p", amount: 200, date: "2026-12-10" }] }),
      loan({ id: "l4", person: "Sam", closedAt: "2026-12-20T00:00:00.000Z" }),
    ]);
    const t = lentTotals(d, makeToUSDLive(d));
    expect(t.owedUSD).toBe(250);
    expect(t.people).toBe(2);
    expect(t.notCounted).toEqual([]);
  });

  it("a loan with its amount missing is left out and named", () => {
    const d = data([loan(), loan({ id: "l2", person: "Maya", amount: null })]);
    const t = lentTotals(d, makeToUSDLive(d));
    expect(t.owedUSD).toBe(200);
    expect(t.notCounted).toEqual(["Maya"]);
  });

  it("the same person twice counts once", () => {
    const d = data([loan(), loan({ id: "l2" })]);
    expect(lentTotals(d, makeToUSDLive(d)).people).toBe(1);
  });
});
