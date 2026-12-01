// TODO 150 (AUDIT 2.4.201): text that isn't a number is cleared when the box is left (a lone "." stayed, shown as "0.", and
// Add stayed on). Typing isn't touched: "." is on the way to ".5". Too many digits for a number reads as infinity; it's
// brought to the ceiling like any figure over it.
import { describe, it, expect, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MoneyInput } from "./Primitives";
import { ThemeProvider } from "../../contexts/ThemeContext";

afterEach(cleanup);
let held = "";
function Box({ start = "", allowNegative = false }: { start?: string; allowNegative?: boolean }) {
  const [v, setV] = useState(start);
  held = v;
  return <ThemeProvider><MoneyInput id="box" value={v} onChange={setV} placeholder="0" max={1000} allowNegative={allowNegative} /></ThemeProvider>;
}
const box = () => document.getElementById("box") as HTMLInputElement;
const type = (v: string) => fireEvent.change(box(), { target: { value: v } });
const leave = () => fireEvent.blur(box());

describe("left", () => {
  it.each(["."])("%j: cleared, and the placeholder shows", (text) => {
    render(<Box />); type(text); leave();
    expect(held).toBe("");
    expect(box().value).toBe("");
    expect(screen.getByPlaceholderText("0")).toBeTruthy();
  });
  it.each(["-", "-.", "."])("%j in a box that takes a minus: cleared", (text) => {
    render(<Box allowNegative />); type(text); leave();
    expect(held).toBe("");
  });
  it("309 digits: brought to the ceiling", () => {
    render(<Box />); type("9".repeat(309)); leave();
    expect(held).toBe("1000");
  });
  it("309 digits below zero, where a minus is allowed: brought to the ceiling below", () => {
    render(<Box allowNegative />); type("-" + "9".repeat(309)); leave();
    expect(held).toBe("-1000");
  });
  it.each([["0", "0"], [".5", ".5"], ["5.", "5."], ["12.30", "12.30"], ["1000", "1000"], ["", ""]])("%j stays as it is", (text, kept) => {
    render(<Box />); type(text); leave();
    expect(held).toBe(kept);
  });
  it("a minus figure stays where a minus is allowed", () => {
    render(<Box allowNegative />); type("-5"); leave();
    expect(held).toBe("-5");
  });
  it("over the ceiling, as before", () => {
    render(<Box />); type("1001"); leave();
    expect(held).toBe("1000");
  });
});

describe("while typing", () => {
  it("\".\" stays, so \".5\" can be typed", () => {
    render(<Box />);
    type("."); expect(held).toBe(".");
    type(".5"); expect(held).toBe(".5");
    leave(); expect(held).toBe(".5");
  });
  it("\"-\" stays where a minus is allowed", () => {
    render(<Box allowNegative />);
    type("-"); expect(held).toBe("-");
    type("-5"); expect(held).toBe("-5");
  });
});
