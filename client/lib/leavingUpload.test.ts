// TODO 137 (owner, 2026-12-09, A): the one listener for the page going away. Home registers what to do; it stays
// registered when Home closes (an edit's upload still waiting its 2.5 s goes when the tab does). It runs when the page
// becomes hidden, or on `pagehide` for a browser that skips that, once per time the page goes away; coming back into
// view allows the next. And which copies may be sent from it at all.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { whenLeaving, canSendWhenLeaving } from "./leavingUpload";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "./localData";

function visibility(v: "hidden" | "visible") {
  Object.defineProperty(document, "visibilityState", { value: v, configurable: true });
}
const hide = () => { visibility("hidden"); document.dispatchEvent(new Event("visibilitychange")); };
const show = () => { visibility("visible"); document.dispatchEvent(new Event("visibilitychange")); };
const pageHide = () => window.dispatchEvent(new Event("pagehide"));

beforeEach(() => { visibility("visible"); });
afterEach(() => { show(); whenLeaving(null); });

describe("whenLeaving", () => {
  it("runs when the page becomes hidden, not when it becomes visible", () => {
    const leave = vi.fn();
    whenLeaving(leave);
    show();
    expect(leave).not.toHaveBeenCalled();
    hide();
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it("runs once per time the page goes away: hidden, then pagehide, is one", () => {
    const leave = vi.fn();
    whenLeaving(leave);
    hide();
    pageHide();
    expect(leave).toHaveBeenCalledTimes(1);
    show();
    hide();
    expect(leave).toHaveBeenCalledTimes(2);
  });

  it("runs on pagehide alone", () => {
    const leave = vi.fn();
    whenLeaving(leave);
    pageHide();
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it("the latest registration is the one that runs; none, nothing runs", () => {
    const first = vi.fn(), second = vi.fn();
    whenLeaving(first);
    whenLeaving(second);
    hide();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    show();
    whenLeaving(null);
    hide();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe("canSendWhenLeaving", () => {
  const on = { syncChoice: { enabled: true, decidedAt: "2026-12-01T09:00:00.000Z" } };
  const empty = { ...DEFAULT_DATA, ...on } as LocalFinancials;
  const one = { ...empty, transactions: [{ id: "e1", amount: 5, currency: "USD", bucket: "WANTS", description: "Milk", date: "2026-12-01" } as StoredTransaction] } as LocalFinancials;

  it("an empty copy holding no deletions: no (its check asks the server, which can't be done from a closing page)", () => {
    expect(canSendWhenLeaving(empty)).toBe(false);
  });
  it("an empty copy holding a deletion: yes", () => {
    expect(canSendWhenLeaving({ ...empty, deletedKeys: { transactions: ["e1"] } } as unknown as LocalFinancials)).toBe(true);
  });
  it("a copy with data: yes", () => {
    expect(canSendWhenLeaving(one)).toBe(true);
  });
});
