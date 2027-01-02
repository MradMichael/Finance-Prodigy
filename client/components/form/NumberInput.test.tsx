// The plain number boxes (owner, 1 Jan 2027: "Build the fix"; plan docs/plans/arabic.md, part 1): salary, payday, safety net,
// the lira rate, a debt's balance and APR, Projections' amount. As type="number" they took no Arabic digits.
import { describe, it, expect, vi, afterEach } from "vitest";
import { useState } from "react";
import { render, fireEvent, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NumberInput } from "./Primitives";
import { ThemeProvider } from "../../contexts/ThemeContext";

afterEach(cleanup);
let held = "";
function Box({ start = "", ring, step, min, max, onLeave }: { start?: string; ring?: boolean; step?: number; min?: number; max?: number; onLeave?: (raw: string) => void }) {
  const [v, setV] = useState(start);
  held = v;
  return <ThemeProvider><NumberInput id="n" inputMode="decimal" value={v} onChange={setV} onLeave={onLeave} ring={ring} step={step} min={min} max={max} /></ThemeProvider>;
}
/** A screen that keeps a number, as Setup's income does: a cut figure, and nothing for 0. */
function Kept({ most }: { most: number }) {
  const [n, setN] = useState(0);
  held = String(n);
  return <ThemeProvider><NumberInput id="n" value={n || ""} onChange={(raw) => setN(Math.min(most, Math.max(0, Number(raw) || 0)))} /></ThemeProvider>;
}
const box = () => document.getElementById("n") as HTMLInputElement;

describe("what it hands its screen", () => {
  it.each([
    ["١٢٥", "125", "125"], ["١٩٫٩", "19.9", "19.9"], ["19٫9", "19.9", "19.9"], ["19,9", "19.9", "19,9"], ["٨٩٬٥٠٠", "89500", "89,500"],
    ["۲۰", "20", "20"], ["-٥", "-5", "-5"], ["12a", "12", "12"], ["1.2.3", "1.23", "1.2.3"],
  ])("%j typed: %s, and the box shows %s", async (text, raw, shown) => {
    render(<Box />);
    await userEvent.type(box(), text);
    expect(held).toBe(raw);
    expect(box().value).toBe(shown);
  });
  it("left, it shows the figure, and its screen is told it", async () => {
    const onLeave = vi.fn();
    render(<Box onLeave={onLeave} />);
    await userEvent.type(box(), "٠٫٩٢");
    fireEvent.blur(box());
    expect(onLeave.mock.calls).toEqual([["0.92"]]);
    expect(box().value).toBe("0.92");
  });
  it("text with no digit is empty", () => {
    render(<Box start="5" />);
    fireEvent.change(box(), { target: { value: "abc" } });
    expect(held).toBe("");
  });
  it("the same with the focus ring", async () => {
    render(<Box ring />);
    await userEvent.type(box(), "٩٫٥");
    expect(held).toBe("9.5");
  });
});

describe("a screen that keeps a number", () => {
  it("a decimal can be typed: the point isn't lost on the way", async () => {
    render(<Kept most={1000} />);
    await userEvent.type(box(), "١٢٫٥");
    expect([held, box().value]).toEqual(["12.5", "12.5"]);
  });
  it("a figure the screen cut shows at once", async () => {
    render(<Kept most={1000} />);
    await userEvent.type(box(), "5000");
    expect([held, box().value]).toEqual(["1000", "1000"]);
  });
});

describe("the up and down keys", () => {
  it("step the figure, within its limits", () => {
    render(<Box start="19.9" step={0.1} min={0} max={20} />);
    fireEvent.keyDown(box(), { key: "ArrowUp" }); expect(held).toBe("20");
    fireEvent.keyDown(box(), { key: "ArrowUp" }); expect(held).toBe("20");
    fireEvent.keyDown(box(), { key: "ArrowDown" }); expect(held).toBe("19.9");
  });
  it("start from 0, or the least it takes, in an empty box", () => {
    render(<Box step={500} min={100} max={1000} />);
    fireEvent.keyDown(box(), { key: "ArrowDown" }); expect(held).toBe("100");
  });
});
