// The owner's notice wording (2026-12-07): every notice where both devices changed something and a value was dropped says
// which was kept and which wasn't, in the asset's pattern: "Kept the later change, <kept>. The other change, <dropped>,
// wasn't kept." Same date and currency formats as before. Without figures, the short form: "... Kept the later change."
// Where the record can't say the kept one is the later (a tie, no edit time, a setting), "Kept <kept>." alone.
// Unchanged: the "different versions" sentences without figures, the line for three or more, the additions line, and the
// corrections that keep both or a duplicate.
import { describe, it, expect } from "vitest";
import { clashSentence, buildMergeNoticeText } from "./syncService";
import { correctionSentence } from "./correctionNotice";
import type { StoredTransaction } from "./localData";

const tx = (o: Partial<StoredTransaction>): StoredTransaction =>
  ({ id: "t1", amount: 47, currency: "USD", bucket: "WANTS", description: "Bistro", date: "2026-10-03", ...o }) as StoredTransaction;

describe("each notice that drops a value", () => {
  it("a transaction both devices changed, the later kept", () => {
    expect(clashSentence({ kind: "transaction", name: "Bistro", kept: 47, other: 40, how: "newer", keptCurrency: "USD", otherCurrency: "USD" }))
      .toBe('Both devices changed "Bistro". Kept the later change, $47. The other change, $40, wasn\'t kept.');
  });
  it("at the same moment: no \"later\"", () => {
    expect(clashSentence({ kind: "transaction", name: "Bistro", kept: 47, other: 40, how: "tie", keptCurrency: "USD", otherCurrency: "USD" }))
      .toBe('Both devices changed "Bistro" at the same moment. Kept $47. The other change, $40, wasn\'t kept.');
  });
  it("different versions (no edit time on either)", () => {
    expect(clashSentence({ kind: "transaction", name: "Bistro", kept: 47, other: 40, how: "versions", keptCurrency: "USD", otherCurrency: "USD" }))
      .toBe('Your devices had different versions of "Bistro". Kept $47. The other version, $40, wasn\'t kept.');
  });
  it("each amount in its own currency", () => {
    expect(clashSentence({ kind: "transaction", name: "Bistro", kept: 4_200_000, other: 47, how: "newer", keptCurrency: "LBP", otherCurrency: "USD" }))
      .toBe('Both devices changed "Bistro". Kept the later change, L£4,200,000. The other change, $47, wasn\'t kept.');
  });
  it("a setting, in its own format", () => {
    expect(clashSentence({ kind: "setting", setting: "income", kept: 3000, other: 3200 }))
      .toBe("Both devices changed your income. Kept $3,000. The other change, $3,200, wasn't kept.");
    expect(clashSentence({ kind: "setting", setting: "payday", kept: 25, other: 1 }))
      .toBe("Both devices changed your payday. Kept the 25th. The other change, the 1st, wasn't kept.");
    expect(clashSentence({ kind: "setting", setting: "lbpRate", kept: 89_500, other: 90_000 }))
      .toBe("Both devices changed your LBP rate. Kept L£89,500 per $1. The other change, L£90,000 per $1, wasn't kept.");
  });
  it("two corrections to one account, the later kept", () => {
    expect(correctionSentence({ kind: "correction", how: "later", account: "ef", key: "ef", name: "Safety net", currency: "USD", kept: 500, other: 450 } as Parameters<typeof correctionSentence>[0]))
      .toBe("Both devices corrected your safety net. Kept the later correction, $500. The other correction, $450, wasn't kept; it's in Recently deleted.");
    expect(correctionSentence({ kind: "correction", how: "later", account: "ef", key: "ef", name: "Safety net", currency: "USD" } as Parameters<typeof correctionSentence>[0]))
      .toBe("Both devices corrected your safety net. Kept the later correction. The other one is in Recently deleted.");
  });
});

describe("the short form, without figures", () => {
  it.each([
    ["goal", 'Both devices changed the goal "Laptop". Kept the later change.'],
    ["debt", 'Both devices changed the debt "Laptop". Kept the later change.'],
    ["recurring", 'Both devices changed the recurring payment "Laptop". Kept the later change.'],
    ["wishlist", 'Both devices changed the wishlist item "Laptop". Kept the later change.'],
    ["trip", 'Both devices changed the trip "Laptop". Kept the later change.'],
    ["foreignEntry", 'Both devices changed the foreign cash entry "Laptop". Kept the later change.'],
    ["category", 'Both devices changed the category "Laptop". Kept the later change.'],
    ["rule", 'Both devices changed the category rule "Laptop". Kept the later change.'],
    ["trackedBalance", 'Both devices changed the tracked balance "Laptop". Kept the later change.'],
    ["asset", 'Both devices changed the asset "Laptop". Kept the later change.'],
  ] as const)("%s", (kind, said) => {
    expect(clashSentence({ kind, name: "Laptop", later: true } as Parameters<typeof clashSentence>[0])).toBe(said);
  });
});

describe("unchanged", () => {
  it("\"different versions\" without figures", () => {
    expect(clashSentence({ kind: "goal", name: "Laptop", later: false })).toBe('Your devices had different versions of the goal "Laptop" — ESSA kept one of them.');
  });
  it("the additions line, with the edits after it as their own sentences", () => {
    const newer = { winner: tx({ amount: 47, updatedAt: "2026-10-06T19:00:00.000Z" }), loser: tx({ amount: 40, updatedAt: "2026-10-06T18:00:00.000Z" }) };
    expect(buildMergeNoticeText(2, [newer]).text)
      .toBe('Merged with your other device — 2 new transactions added. Both devices changed "Bistro". Kept the later change, $47. The other change, $40, wasn\'t kept.');
    expect(buildMergeNoticeText(0, [newer]).text)
      .toBe('Both devices changed "Bistro". Kept the later change, $47. The other change, $40, wasn\'t kept.');
  });
  it("two later edits: a sentence each", () => {
    const one = { winner: tx({ id: "a", description: "A", amount: 47, updatedAt: "2026-10-06T19:00:00.000Z" }), loser: tx({ id: "a", description: "A", amount: 40, updatedAt: "2026-10-06T18:00:00.000Z" }) };
    const two = { winner: tx({ id: "b", description: "B", amount: 12, updatedAt: "2026-10-06T19:00:00.000Z" }), loser: tx({ id: "b", description: "B", amount: 9, updatedAt: "2026-10-06T18:00:00.000Z" }) };
    expect(buildMergeNoticeText(0, [one, two]).text)
      .toBe('Both devices changed "A". Kept the later change, $47. The other change, $40, wasn\'t kept. Both devices changed "B". Kept the later change, $12. The other change, $9, wasn\'t kept.');
  });
});
