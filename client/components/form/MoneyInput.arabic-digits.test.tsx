// Arabic digits in the amount boxes (owner, 1 Jan 2027: "Build the fix"; plan docs/plans/arabic.md, part 1). The box showed
// nothing for "١٢٥" and read "12٫50", with the Arabic decimal mark, as 1250.
import { describe, it, expect, afterEach } from "vitest";
import { useState } from "react";
import { render, fireEvent, cleanup, act } from "@testing-library/react";
import { MoneyInput } from "./Primitives";
import { ThemeProvider } from "../../contexts/ThemeContext";

afterEach(cleanup);
let held = "";
function Box({ start = "", allowNegative = false }: { start?: string; allowNegative?: boolean }) {
  const [v, setV] = useState(start);
  held = v;
  return <ThemeProvider><MoneyInput id="box" value={v} onChange={setV} placeholder="0" max={10_000_000} allowNegative={allowNegative} /></ThemeProvider>;
}
const box = () => document.getElementById("box") as HTMLInputElement;
const enter = async () => { await act(async () => { box().focus(); await Promise.resolve(); }); };
/** One key where the caret is, as a keypad sends it. */
const key = (k: string) => {
  const at = box().selectionStart ?? box().value.length;
  const value = box().value.slice(0, at) + k + box().value.slice(at);
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  set.call(box(), value);
  box().setSelectionRange(at + 1, at + 1);
  fireEvent.input(box());
};
const keys = (text: string) => { for (const k of text) key(k); };
const leave = () => fireEvent.blur(box());

describe("typed a key at a time", () => {
  it.each([
    ["١٢٥", "125", "125"], ["١٢٫٥٠", "12.50", "12.50"], ["12٫50", "12.50", "12.50"], ["١٬٢٥٠", "1250", "1,250"],
    ["١٢،٥٠", "12.50", "12.50"], ["۱۲۵", "125", "125"], ["٨٩٥٠٠", "89500", "89,500"],
  ])("%j is %s, and the box reads %s once it's left", async (text, figure, shown) => {
    render(<Box />); await enter(); keys(text);
    expect(held).toBe(figure);
    leave();
    expect(box().value).toBe(shown);
  });
  it("the box shows each digit as 0 to 9 as it's typed", async () => {
    render(<Box />); await enter(); keys("٤٢٫٥");
    expect(box().value).toBe("42.5");
  });
  it("a minus figure, where a minus is allowed", async () => {
    render(<Box allowNegative />); await enter(); keys("-٣٫٧٥"); leave();
    expect(held).toBe("-3.75");
  });
});

it("digits typed inside a figure land where the caret is", async () => {
  render(<Box start="100" />); await enter();
  box().setSelectionRange(1, 1);
  keys("٢٥");
  expect(held).toBe("12500");
  expect(box().selectionStart).toBe(3);
});

it("pasted with its currency", async () => {
  render(<Box />); await enter();
  fireEvent.change(box(), { target: { value: "١٬٢٥٠٬٠٠٠ ليرة" } }); leave();
  expect(box().value).toBe("1,250,000");
});
