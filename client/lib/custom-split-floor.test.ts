// A custom split let Needs go up to 95%, so Wants took its 5% and Savings got what was left: Needs 91 gave Savings 4,
// Needs 93 gave 2, and Needs 95 or more gave 0, below the 5% floor every bucket is meant to keep. Needs now stops at
// 90%, so Wants and Savings both keep their 5%.
import { it, expect } from "vitest";
import { floorCustomSplit, MIN_SPLIT_PCT } from "./localData";

it("Needs above 90 stops at 90, and Savings keeps its 5%", () => {
  expect(floorCustomSplit(91, 30)).toEqual({ needs: 90, wants: 5, savings: 5 });
  expect(floorCustomSplit(93, 5)).toEqual({ needs: 90, wants: 5, savings: 5 });
  expect(floorCustomSplit(100, 0)).toEqual({ needs: 90, wants: 5, savings: 5 });
});

it("no bucket ever goes below the floor, whatever is stored", () => {
  for (let n = -10; n <= 110; n += 1) {
    for (let w = -10; w <= 110; w += 5) {
      const s = floorCustomSplit(n, w);
      expect({ n, w, lowest: Math.min(s.needs, s.wants, s.savings) >= MIN_SPLIT_PCT }).toEqual({ n, w, lowest: true });
      expect(s.needs + s.wants + s.savings).toBe(100);
    }
  }
});

it("a split already in range is left as it is", () => {
  expect(floorCustomSplit(90, 5)).toEqual({ needs: 90, wants: 5, savings: 5 });
  expect(floorCustomSplit(85, 10)).toEqual({ needs: 85, wants: 10, savings: 5 });
  expect(floorCustomSplit(60, 30)).toEqual({ needs: 60, wants: 30, savings: 10 });
  expect(floorCustomSplit(70, 50)).toEqual({ needs: 70, wants: 25, savings: 5 });
});
