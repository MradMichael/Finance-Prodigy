// The Android app's icon and start screen are ESSA's own (docs/plans/android-icon.md), not the placeholder of the tool
// that builds the app. Android crops the icon to each phone's shape and promises only the middle circle of 66 of the
// layer's 108 dp, so the gold tile has to stay inside it.
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { decodePng } from "./scripts/png.mjs";

const res = join(process.cwd(), "android", "app", "src", "main", "res");
const xml = (...p: string[]) => readFileSync(join(res, ...p), "utf8");
const SIZES: Record<string, number> = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };

for (const [density, size] of Object.entries(SIZES)) {
  describe(`the ${density} foreground`, () => {
    const img = decodePng(readFileSync(join(res, `mipmap-${density}`, "ic_launcher_foreground.png")));
    const at = (x: number, y: number) => Array.from(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));

    it("is the size Android expects", () => {
      expect([img.width, img.height]).toEqual([size, size]);
    });

    it("is gold all over, never the placeholder's blue, and stays inside the circle every phone shows", () => {
      const c = (size - 1) / 2, r = (size * 33) / 108;
      let drawn = 0, blue = 0, outside = 0;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const [red, , b, a] = at(x, y);
        if (a < 8) continue;
        drawn++;
        if (b >= red) blue++;
        if (Math.hypot(x - c, y - c) > r) outside++;
      }
      expect(drawn).toBeGreaterThan(size * size * 0.15); // the tile is there, not an empty layer
      expect(blue).toBe(0);
      expect(outside).toBe(0);
    });

    it("has the E cut out of it, so the ink shows through", () => {
      const p = (n: number) => Math.round((n / 108) * size);
      expect(at(p(49), p(54))[3]).toBe(0); // the E's upright
      expect(at(p(33), p(54))[3]).toBe(255); // the tile beside it
    });
  });
}

it("both icons put the foreground on ESSA's ink, and offer it to phones that recolour icons", () => {
  expect(xml("values", "ic_launcher_background.xml")).toContain('<color name="ic_launcher_background">#0B1F1E</color>');
  for (const f of ["ic_launcher.xml", "ic_launcher_round.xml"]) {
    const icon = xml("mipmap-anydpi-v26", f);
    expect(icon).toContain('<background android:drawable="@color/ic_launcher_background"/>');
    expect(icon).toContain('<foreground android:drawable="@mipmap/ic_launcher_foreground"/>');
    expect(icon).toContain('<monochrome android:drawable="@mipmap/ic_launcher_foreground"/>');
  }
});

it("the start screen shows the same E on ink", () => {
  const splash = xml("drawable", "splash.xml");
  expect(splash).toContain('android:drawable="@color/ic_launcher_background"');
  expect(splash).toContain('android:drawable="@mipmap/ic_launcher_foreground"');
  expect(xml("values", "styles.xml")).toContain('<item name="windowSplashScreenBackground">@color/ic_launcher_background</item>');
});

it("no placeholder picture is left behind", () => {
  const left = readdirSync(res).flatMap((d) => readdirSync(join(res, d)).map((f) => `${d}/${f}`))
    .filter((f) => /splash\.png$|ic_launcher(_round)?\.png$|^drawable.*ic_launcher/.test(f));
  expect(left).toEqual([]);
  expect(existsSync(join(res, "drawable", "splash.xml"))).toBe(true);
});
