// What a merge says of two devices' changes, and what a change in a closed cycle says, in French and Arabic
// (docs/plans/arabic.md, part 5): no English is left and no place in a sentence is left unfilled. The English is pinned
// by the merges' own tests. Names are numbers and signs, so any word is ESSA's.
import { it, expect, afterEach } from "vitest";
import { CLOSED_TOTALS_SENTENCE } from "./closedCycleNotice";
import type { ClosedEdit } from "./closedEditNotice";
import { leftInEnglish, leftUnfilled } from "./everyWord.fixture";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "./localData";
import type { MergeClash } from "./syncMerge";
import { buildMergeNoticeText, collapsedConflictLine, detectNonTransactionDivergence } from "./syncService";
import { speak } from "./words";
import { AR } from "./words/ar";
import { FR } from "./words/fr";

afterEach(() => speak("en", {}));

const COUNTS = [1, 2, 7, 40];
const row = (amount: number | null, updatedAt?: string) => ({ id: "t1", amount, currency: "USD", bucket: "WANTS", description: "*1", date: "2026-10-18", updatedAt }) as StoredTransaction;
const EARLY = "2026-10-18T08:00:00.000Z", LATE = "2026-10-19T08:00:00.000Z";
const NAMED = ["goal", "debt", "recurring", "wishlist", "trip", "foreignEntry", "lent", "category", "rule", "trackedBalance", "asset"] as const;
const SETTINGS = {
  income: [1000, 2000], lbpRate: [89_500, 90_000], payday: [1, 22], efTarget: [1, 6], earlySalary: [[], ["2026-10-18", "2026-09-18"]],
  yearPlan: ["1", "2"],
  budget: [{ rule: "50-30-20" }, { rule: "custom", needs: 40, wants: 30 }],
} as const;
const corrected = (more: object) => (["ef", "debt", "goal"] as const).map((account) => ({ kind: "correction", account, key: account, name: "*2", currency: "USD", kept: 900, other: 800, result: 850, ...more }) as MergeClash);
const CLASHES: MergeClash[] = [
  ...NAMED.flatMap((kind) => [true, false].map((later) => ({ kind, name: "*3", later }) as MergeClash)),
  { kind: "asset", name: "*3", later: true, kept: 5, other: 6, currency: "LBP" },
  ...Object.entries(SETTINGS).flatMap(([setting, [kept, other]]) => [{ kind: "setting", setting, kept, other }, { kind: "setting", setting, kept: other, other: kept }] as MergeClash[]),
  ...(["newer", "tie", "versions"] as const).map((how) => ({ kind: "transaction", name: "*4", kept: 5, other: null, how }) as MergeClash),
  ...(["later", "same", "close"] as const).flatMap((how) => corrected({ how })), ...corrected({ how: "later", other: null }),
  ...(["up", "down", "mixed"] as const).flatMap((movedDirection) => [1, 2, 7, 40].flatMap((movedCount) => [90, null].flatMap((kept) =>
    corrected({ how: "crossed", kept, other: null, moved: movedDirection === "down" ? -30 : 30, movedCount, movedDirection })))),
];
const OTHER = {
  ...DEFAULT_DATA, goals: [{ id: "1" }], debts: [{ id: "1" }], recurring: [{ id: "1" }], assets: [{ id: "1" }], cards: [{ id: "1" }],
  income: 1, lbpRate: 1, budgetRule: "custom", cycleStartDay: 9, emergencyFundTargetMonths: 9,
} as unknown as LocalFinancials;

const notice = (...a: Parameters<typeof buildMergeNoticeText>) => buildMergeNoticeText(...a).text;
/** Every sentence, in the language picked now. */
const everything = () => [
  ...COUNTS.map((n) => notice(n, [])),
  ...CLASHES.map((c) => notice(0, [], [c])),
  ...[[LATE, EARLY], [EARLY, EARLY], [undefined, undefined]].map(([w, l]) => notice(0, [{ winner: row(5, w), loser: row(6, l) }])),
  ...[3, 11, 100].flatMap((n) => ["transaction", "goal"].map((kind) => collapsedConflictLine(Array.from({ length: n }, (_, i) => ({ kind, name: `*${i}` }))))),
  notice(0, [], CLASHES.filter((c) => c.kind === "setting")),
  notice(0, [], [], [], detectNonTransactionDivergence(DEFAULT_DATA, OTHER)), notice(0, [], [], [], ["debts"]), notice(0, [], [], [], ["year plan"]), notice(0, [], [], [], ["LBP rate"]),
  ...(["changed", "added", "deleted"] as ClosedEdit["kind"][]).map((kind) => notice(0, [], [], [], [], [{ kind, description: "*5", amount: 5, currency: "USD", cycleLabel: "1" }])),
  ...[true, false].map((kept) => notice(0, [], [], [], [], [], { at: LATE, kept })),
  ...[undefined, LATE].map((undoneClosedAt) => notice(0, [], [], [{ cycleLabel: "1", standingClosedAt: EARLY, undoneClosedAt }])),
  ...[1, 2, 3, 11].map((n) => CLOSED_TOTALS_SENTENCE(Array.from({ length: n }, (_, i) => `${i}`))),
];

it.each([["fr", FR], ["ar", AR]] as const)("%s: each sentence is worded, with its figures in place", (language, words) => {
  const english = everything();
  speak(language, words);
  const said = everything();
  expect(said).toHaveLength(english.length);
  expect(said.filter((s) => !s)).toEqual([]);
  expect(leftInEnglish(language, said, english)).toEqual([]);
  expect(leftUnfilled(said)).toEqual([]);
});
