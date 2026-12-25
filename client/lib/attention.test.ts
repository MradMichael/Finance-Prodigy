// Which lines Home's Needs attention shows at once (docs/plans/laptop-test-fixes.md, 2): the three most urgent, then
// every old-rate warning, since each figure outside dollars rests on a rate. The rest is counted, never dropped silently.
import { it, expect } from "vitest";
import { attentionLines, type Alert } from "./attention";

const a = (id: string, severity: Alert["severity"] = "warning"): Alert => ({ id, severity, message: id, screen: "overview" });
const ids = (l: Alert[]) => l.map((x) => x.id);
const BILLS = [a("renewal-1", "critical"), a("renewal-2"), a("renewal-3")];

it("three bills due: the old-rate warnings still show, after them", () => {
  const r = attentionLines([...BILLS, a("rate-stale"), a("rate-stale-EUR")]);
  expect(ids(r.shown)).toEqual(["renewal-1", "renewal-2", "renewal-3", "rate-stale", "rate-stale-EUR"]);
  expect(r.hidden).toEqual([]);
});

it("anything else past the third is hidden, in order", () => {
  const r = attentionLines([...BILLS, a("rate-stale"), a("dollar-share"), a("balance-c1")]);
  expect(ids(r.shown)).toEqual(["renewal-1", "renewal-2", "renewal-3", "rate-stale"]);
  expect(ids(r.hidden)).toEqual(["dollar-share", "balance-c1"]);
});

it("an old rate already among the three shows once", () => {
  const r = attentionLines([a("renewal-1", "critical"), a("rate-stale"), a("balance-c1"), a("balance-c2")]);
  expect(ids(r.shown)).toEqual(["renewal-1", "rate-stale", "balance-c1"]);
  expect(ids(r.hidden)).toEqual(["balance-c2"]);
});

it("three or fewer: all shown, nothing hidden", () => {
  expect(attentionLines(BILLS)).toEqual({ shown: BILLS, hidden: [] });
  expect(attentionLines([])).toEqual({ shown: [], hidden: [] });
});
