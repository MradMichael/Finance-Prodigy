// A comma typed as the decimal mark (owner, 18 Dec 2026: "Fix the comma bug now"; plan docs/plans/decimal-comma.md).
// The box keeps what is typed while it has focus and hands the screen the figure with a point.
import { describe, it, expect, afterEach } from "vitest";
import { useState } from "react";
import { render, fireEvent, cleanup, act } from "@testing-library/react";
import { MoneyInput } from "./Primitives";
import { ThemeProvider } from "../../contexts/ThemeContext";

afterEach(cleanup);
let held = "";
function Box({ allowNegative = false }: { allowNegative?: boolean }) {
  const [v, setV] = useState("");
  held = v;
  return <ThemeProvider><MoneyInput id="box" value={v} onChange={setV} placeholder="0" max={1_000_000} allowNegative={allowNegative} /></ThemeProvider>;
}
const box = () => document.getElementById("box") as HTMLInputElement;
/** Focused as a person focuses it: the box swaps to the bare figure once the focusing task is over. */
const enter = async () => { await act(async () => { box().focus(); await Promise.resolve(); }); };
const type = (v: string) => fireEvent.change(box(), { target: { value: v } });
const leave = () => fireEvent.blur(box());
/** Typed one key at a time, as a phone does. */
const keys = (text: string) => { for (let i = 1; i <= text.length; i++) type(text.slice(0, i)); };

describe("typed with a decimal comma", () => {
  it("\"12,50\" is 12.50, and the box shows what was typed", async () => {
    render(<Box />); await enter(); keys("12,50");
    expect(held).toBe("12.50");
    expect(box().value).toBe("12,50");
  });
  it("left, it shows as 12.50", async () => {
    render(<Box />); await enter(); keys("12,50"); leave();
    expect(held).toBe("12.50");
    expect(box().value).toBe("12.50");
  });
  it("\"0,92\" is 0.92", async () => {
    render(<Box />); await enter(); keys("0,92"); leave();
    expect(held).toBe("0.92");
  });
  it("\"12,\" on the way to \"12,5\"", async () => {
    render(<Box />); await enter();
    type("12,"); expect(held).toBe("12.");
    type("12,5"); expect(held).toBe("12.5");
  });
  it("a minus figure, where a minus is allowed", async () => {
    render(<Box allowNegative />); await enter(); keys("-3,75"); leave();
    expect(held).toBe("-3.75");
  });
});

describe("commas that group thousands still do", () => {
  it("\"1,000\" typed a key at a time is 1000, not 1.000", async () => {
    render(<Box />); await enter(); keys("1,000");
    expect(held).toBe("1000");
    expect(box().value).toBe("1,000");
    leave();
    expect(box().value).toBe("1,000");
  });
  it("\"1,234.50\" pasted is 1234.50", async () => {
    render(<Box />); await enter(); type("1,234.50"); leave();
    expect(held).toBe("1234.50");
    expect(box().value).toBe("1,234.50");
  });
});
