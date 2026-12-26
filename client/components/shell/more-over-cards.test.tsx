// docs/plans/update-first-open.md: on a phone, the cards at the bottom of the screen (What's new, the Reload notice, the
// merge notice, the "Logged" line) float where the More panel opens. The panel has to be above them, or its lower rows
// can't be tapped. The layout itself isn't measured here (jsdom has none): the test compares the layers the classes give.
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import fs from "fs";
import path from "path";
import BottomNav from "./BottomNav";
import { ThemeProvider } from "../../contexts/ThemeContext";

afterEach(cleanup);
const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");
const layerOf = (classes: string): number | null => {
  const m = /(?:^|\s)z-(?:\[(\d+)\]|(\d+))(?=\s|$)/.exec(classes);
  return m ? Number(m[1] ?? m[2]) : null;
};
/** Every card fixed above the bottom navigation, with its layer. */
const cards = ["components/WhatsNew.tsx", "components/UpdateNotice.tsx", "components/InputPanel.tsx", "app/page.tsx"]
  .flatMap((file) => [...read(file).matchAll(/className="([^"]*\bfixed\b[^"]*bottom-\[calc\([\d.]+rem\+env\(safe-area-inset-bottom\)\)\][^"]*)"/g)]
    .filter((m) => !m[1].includes("bottom-[calc(1rem+")) // Home's loading messages: no navigation is up yet
    .map((m) => ({ file, layer: layerOf(m[1]) })));

it("the open More panel is above every card at the bottom of the screen", () => {
  expect(cards.map((c) => c.file)).toEqual(expect.arrayContaining(["components/WhatsNew.tsx", "components/UpdateNotice.tsx", "components/InputPanel.tsx", "app/page.tsx"]));
  render(<ThemeProvider><BottomNav screen="overview" setScreen={vi.fn()} /></ThemeProvider>);
  fireEvent.click(screen.getByRole("button", { name: /More/ }));
  const layer = layerOf(document.getElementById("bottom-nav-more")!.className);
  expect(layer).not.toBeNull();
  for (const c of cards) expect({ ...c, below: layer! > (c.layer ?? 0) }).toEqual({ ...c, below: true });
});

it("nothing between the panel and the page holds its layer down", () => {
  render(<ThemeProvider><BottomNav screen="overview" setScreen={vi.fn()} /></ThemeProvider>);
  fireEvent.click(screen.getByRole("button", { name: /More/ }));
  // The navigation's own box: positioned, with no layer, transform or opacity of its own.
  expect(document.getElementById("bottom-nav-more")!.parentElement!.className.split(" ")).toEqual(["md:hidden", "relative", "flex-shrink-0"]);
});

it("picking a screen closes the panel, so the card is back", () => {
  const setScreen = vi.fn();
  render(<ThemeProvider><BottomNav screen="overview" setScreen={setScreen} /></ThemeProvider>);
  fireEvent.click(screen.getByRole("button", { name: /More/ }));
  fireEvent.click(screen.getByRole("button", { name: /Statistics/ }));
  expect(setScreen).toHaveBeenCalledWith("statistics");
  expect(document.getElementById("bottom-nav-more")).toBeNull();
});
