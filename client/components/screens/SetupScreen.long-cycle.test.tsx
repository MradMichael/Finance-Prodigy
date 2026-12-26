// docs/plans/audit-five-more.md, 1: a payday change that leaves one very long cycle says how long it is, before it's saved.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import SetupScreen from "./SetupScreen";
import { computeDashboard } from "../../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials } from "../../lib/localData";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const OLD = { id: "old", amount: 10, currency: "USD", bucket: "WANTS", description: "old", date: "2026-10-05", paymentMethod: "cash" };
function open(now: string, day: number) {
  vi.setSystemTime(new Date(`${now}T12:00:00`));
  const data = { ...DEFAULT_DATA, income: 3000, cycleStartDay: day, transactions: [OLD] } as LocalFinancials;
  const onChange = vi.fn();
  render(<SetupScreen financials={data} dashData={computeDashboard(data)} onChange={onChange} />);
  return onChange;
}
const move = (day: string) => fireEvent.change(screen.getByLabelText(/Payday \(day of month\)/i), { target: { value: day } });
/** The box a button is in, read whole. */
const box = (button: RegExp) => screen.getByRole("button", { name: button }).parentElement!.parentElement!.textContent!;
const long = (n: number) => `(${n} days, judged on one month's income)`;

describe("moving the payday", () => {
  it("from the 1st to a day already passed: each long cycle says its days", () => {
    const onChange = open("2026-12-27", 1);
    move("26");
    const text = box(/^Move payday$/);
    // Move payday: 1 Dec to 25 Jan. From this month: 1 Nov to 25 Dec.
    expect(text).toContain(`1 Dec – 25 Jan ${long(56)}`);
    expect(text).toContain(`1 Nov – 25 Dec ${long(55)}`);
    // The cycle from the 26th is an ordinary one.
    expect(text).toContain("26 Dec – 25 Jan,");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("an ordinary change says nothing of it", () => {
    open("2026-12-27", 20);
    move("26");
    const text = box(/^Move payday$/);
    expect(text).toContain("20 Dec – 25 Jan");
    expect(text).not.toContain("days, judged");
  });
});

describe("I got paid today", () => {
  it("back to the usual day next month can make this one long", () => {
    open("2027-01-06", 26);
    fireEvent.click(screen.getByRole("button", { name: "I got paid today" }));
    const text = box(/^Start it, keep the 6th$/);
    expect(text).toContain(`6 Jan – 25 Feb ${long(51)}`);
    expect(text).toContain("6 Jan – 5 Feb,");
  });
});
