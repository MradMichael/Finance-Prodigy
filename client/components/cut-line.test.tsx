// TODO 152, PR C (owner, 2026-12-01/03: M8, M9). When a box is cut to its limit, one line under it says so, tied to it for a
// screen reader. D-S1, while what's typed is over: "The most this box takes is 100,000,000." D-S2, once cut: "Cut to
// 100,000,000, the most this box takes." It goes when the box changes. No currency sign: the words are the same everywhere.
// Under and at the limit, no line. M9: while a box is over, Enter saves nothing (the form's Add and Save are off too, per
// form: amount-boxes.over-limit.test.tsx). The boxes that cut without MoneyInput: Setup's income, Currency's rate and
// Projections' monthly amount (the first and the last cut as they're typed, so only D-S2 shows).
import { describe, it, expect, vi, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { ThemeProvider } from "../contexts/ThemeContext";
import { MoneyInput } from "./form/Primitives";
import SetupScreen from "./screens/SetupScreen";
import CurrencyScreen from "./screens/CurrencyScreen";
import ProjectionsScreen from "./screens/ProjectionsScreen";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials } from "../lib/localData";

afterEach(cleanup);

const OVER_1000 = "The most this box takes is 1,000.";
const CUT_1000 = "Cut to 1,000, the most this box takes.";
function Box({ max = 1000, neg = false, describedBy, onKey }: { max?: number; neg?: boolean; describedBy?: string; onKey?: (e: React.KeyboardEvent) => void }) {
  const [v, setV] = useState("");
  return <ThemeProvider><div onKeyDown={onKey}><MoneyInput id="b" value={v} onChange={setV} max={max} allowNegative={neg} describedBy={describedBy} /></div></ThemeProvider>;
}
const box = () => document.getElementById("b") as HTMLInputElement;
const type = (v: string) => fireEvent.change(box(), { target: { value: v } });
/** The line the box is described by, if any. */
const lineOf = () => {
  const ids = (box().getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);
  return ids.map((id) => document.getElementById(id)?.textContent ?? "").filter((t) => t.startsWith("The most") || t.startsWith("Cut to")).join("");
};
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");

describe("a money box", () => {
  it("under and at the limit: no line", () => {
    render(<Box />);
    type("500"); expect(text()).not.toMatch(/The most|Cut to/);
    type("1000"); expect(text()).not.toMatch(/The most|Cut to/);
    fireEvent.blur(box()); expect(text()).not.toMatch(/The most|Cut to/);
  });
  it("over: \"The most this box takes is ...\", the box described by it, in a line read out as it changes", () => {
    render(<Box />);
    type("1500");
    expect(lineOf()).toBe(OVER_1000);
    const line = box().parentElement!.querySelector("[aria-live]")!;
    expect([line.textContent, line.getAttribute("aria-live")]).toEqual([OVER_1000, "polite"]);
  });
  it("left: cut to the most, \"Cut to ..., the most this box takes.\"", () => {
    render(<Box />);
    type("1500"); fireEvent.blur(box());
    expect(box().value).toBe("1,000");
    expect(lineOf()).toBe(CUT_1000);
  });
  it("gone when the box changes", () => {
    render(<Box />);
    type("1500"); fireEvent.blur(box());
    type("900");
    expect(text()).not.toMatch(/The most|Cut to/);
  });
  it("a box that takes a minus: past the most either way", () => {
    render(<Box neg />);
    type("-1500"); expect(lineOf()).toBe(OVER_1000);
    fireEvent.blur(box()); expect(box().value).toBe("-1,000");
    expect(lineOf()).toBe("Cut to -1,000, the most this box takes.");
  });
  it("the limit as the box reads it, with its thousands (a lira box)", () => {
    render(<Box max={8_950_000_000_000} />);
    type("9".repeat(14));
    expect(lineOf()).toBe("The most this box takes is 8,950,000,000,000.");
  });
  it("a line it was already described by stays", () => {
    render(<Box describedBy="other" />);
    expect(box().getAttribute("aria-describedby")).toBe("other");
    type("1500");
    expect(box().getAttribute("aria-describedby")!.split(" ")[0]).toBe("other");
    expect(lineOf()).toBe(OVER_1000);
  });
  it("M9: Enter while over saves nothing (it reaches no form) and cuts the box, as Goals' Enter always did; Enter again goes on", () => {
    const onKey = vi.fn();
    render(<Box onKey={onKey} />);
    type("1500");
    const over = fireEvent.keyDown(box(), { key: "Enter" });
    expect(over).toBe(false); // its default (a form's submit) prevented
    expect(onKey).not.toHaveBeenCalled();
    expect(box().value).toBe("1,000");
    expect(lineOf()).toBe(CUT_1000);
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onKey).toHaveBeenCalledTimes(1);
  });
  it("the empty line takes no room, and the box isn't described by it", () => {
    render(<Box />);
    const line = box().parentElement!.querySelector("[aria-live]")!;
    expect([line.textContent, line.className]).toEqual(["", ""]);
    expect(box().hasAttribute("aria-describedby")).toBe(false);
  });
});

const data = (o: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, ...o }) as LocalFinancials;

describe("the boxes that cut without MoneyInput", () => {
  it("Setup's income: cut as it's typed, and said", () => {
    const d = data();
    const onChange = vi.fn();
    render(<SetupScreen financials={d} dashData={computeDashboard(d)} onChange={onChange} />);
    const income = document.getElementById("setup-income") as HTMLInputElement;
    fireEvent.change(income, { target: { value: "2000000" } });
    expect(onChange.mock.calls.at(-1)![0].income).toBe(1_000_000);
    expect(text()).toContain("Cut to 1,000,000, the most this box takes.");
    expect(income.getAttribute("aria-describedby")).toContain(screen.getByText("Cut to 1,000,000, the most this box takes.").id);
    fireEvent.change(income, { target: { value: "4000" } });
    expect(text()).not.toContain("Cut to");
  });
  it("Currency's rate: said while over, cut when left, and said", () => {
    const d = data();
    render(<CurrencyScreen financials={d} onChange={vi.fn()} />);
    const rate = document.getElementById("currency-lbp-rate") as HTMLInputElement;
    fireEvent.change(rate, { target: { value: "20000000" } });
    expect(text()).toContain("The most this box takes is 10,000,000.");
    fireEvent.blur(rate, { target: { value: "20000000" } });
    expect(text()).toContain("Cut to 10,000,000, the most this box takes.");
    expect(rate.getAttribute("aria-describedby")).toContain(screen.getByText("Cut to 10,000,000, the most this box takes.").id);
    fireEvent.change(rate, { target: { value: "90000" } });
    expect(text()).not.toMatch(/The most this box|Cut to/);
  });
  it("Projections' monthly amount: cut as it's typed, and said", () => {
    const d = data();
    render(<ProjectionsScreen financials={d} dashData={computeDashboard(d)} />);
    const amount = screen.getByRole("spinbutton", { name: "Monthly amount to plan with" }) as HTMLInputElement;
    fireEvent.change(amount, { target: { value: "50000" } });
    expect(amount.value).toBe("9000");
    expect(text()).toContain("Cut to 9,000, the most this box takes.");
    expect(amount.getAttribute("aria-describedby")).toContain(screen.getByText("Cut to 9,000, the most this box takes.").id);
    fireEvent.change(amount, { target: { value: "800" } });
    expect(text()).not.toContain("Cut to");
  });
});
