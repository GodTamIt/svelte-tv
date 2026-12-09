// SPDX-License-Identifier: Apache-2.0
//
// A baked strip has to lay down what the gradient shader would: a view with no
// colour of its own writes the gradient's colour times its alpha and an alpha of
// alpha squared. A strip that stored the straight colour, or premultiplied it
// once, would darken what's below it differently. The dither may move each byte,
// never the average.

import { describe, expect, it } from "vitest";
import { bakeGradientStrip, gradientAxis, TILE, tintedGradient, visibleSpan } from "../../src/primitives/bakedGradient.js";

type Strip = ReturnType<typeof bakeGradientStrip>;
const at = (strip: Strip, x: number, y: number) =>
  Array.from(strip.bytes.slice((y * strip.width + x) * 4, (y * strip.width + x) * 4 + 4));

/** Each channel's mean across the tile at a point along the strip. */
function mean(strip: Strip, along: number, horizontal: boolean) {
  const sum = [0, 0, 0, 0];
  for (let across = 0; across < TILE; across++) {
    (horizontal ? at(strip, along, across) : at(strip, across, along)).forEach((value, c) => { sum[c]! += value; });
  }
  return sum.map((value) => value / TILE);
}

const RIGHT = -Math.PI / 2;

describe("bakeGradientStrip", () => {
  it("stores the shader's premultiplied output, alpha squared", () => {
    const strip = bakeGradientStrip({ colors: [0x80808080, 0x80808080], angle: RIGHT }, "right", 256);
    const [r, g, b, a] = mean(strip, 100, true);
    const half = 0x80 / 255;
    for (const value of [r, g, b]) expect(value).toBeCloseTo(half * half * 255, 0);
    expect(a).toBeCloseTo(half * half * 255, 0);
  });

  it("dithers each byte by under a level and keeps the mean", () => {
    const strip = bakeGradientStrip({ colors: [0x07080bfa, 0x07080b00], angle: RIGHT }, "right", 1000);
    const along = 300;
    const t = (along + 0.5) / 1000;
    const a = (0xfa / 255) * (1 - t * t * (3 - 2 * t));
    const values = Array.from({ length: TILE }, (_, across) => at(strip, along, across)[3]!);
    for (const value of values) expect(Math.abs(value - a * a * 255)).toBeLessThan(1);
    expect(new Set(values).size).toBeGreaterThan(1);
    expect(mean(strip, along, true)[3]).toBeCloseTo(a * a * 255, 0);
  });

  it("rounds without noise when asked not to dither", () => {
    const strip = bakeGradientStrip({ colors: [0x07080bfa, 0x07080b00], angle: RIGHT }, "right", 1000, false);
    expect(new Set(Array.from({ length: TILE }, (_, across) => at(strip, 300, across)[3])).size).toBe(1);
  });

  it("runs an upward gradient from the bottom", () => {
    const strip = bakeGradientStrip({ colors: [0x000000ff, 0x00000000], angle: Math.PI }, "up", 100);
    expect(strip.width).toBe(TILE);
    expect(at(strip, 0, 99)[3]).toBeGreaterThan(240);
    expect(at(strip, 0, 0)[3]).toBe(0);
  });

  it("leaves a clear stretch clear", () => {
    const strip = bakeGradientStrip({ colors: [0x07080bfa, 0x07080b00, 0x07080b00], angle: RIGHT, stops: [0, 0.5, 1] }, "right", 200);
    for (let across = 0; across < TILE; across++) expect(at(strip, 150, across)).toEqual([0, 0, 0, 0]);
  });
});

describe("gradientAxis", () => {
  it("names the four axes and nothing between", () => {
    expect(gradientAxis(0)).toBe("down");
    expect(gradientAxis(Math.PI)).toBe("up");
    expect(gradientAxis(RIGHT)).toBe("right");
    expect(gradientAxis(Math.PI / 2)).toBe("left");
    expect(gradientAxis(Math.PI / 4)).toBeNull();
  });
});

describe("tintedGradient", () => {
  it("multiplies each colour's channels and keeps its alpha", () => {
    expect(tintedGradient({ colors: [0xffffff80, 0x80808000] }, 0x40206080).colors).toEqual([0x40206080, 0x20103000]);
  });
});

describe("visibleSpan", () => {
  it("trims the clear ends a strip need not draw", () => {
    expect(visibleSpan({ colors: [0x000000fa, 0x000000d9, 0x00000073, 0x00000000], stops: [0, 0.35, 0.62, 0.9] })).toEqual([0, 0.9]);
    expect(visibleSpan({ colors: [0x00000000, 0x00000000, 0x000000ff, 0x00000000], stops: [0, 0.2, 0.5, 1] })).toEqual([0.2, 1]);
    expect(visibleSpan({ colors: [0x00000000, 0x00000000] })).toBeNull();
  });

  it("bakes a span as the same texels the whole strip has there", () => {
    const gradient = { colors: [0x07080bfa, 0x07080b73, 0x07080b00], angle: RIGHT, stops: [0, 0.5, 0.9] };
    const whole = bakeGradientStrip(gradient, "right", 400, false);
    const part = bakeGradientStrip(gradient, "right", 400, false, 100, 260);
    expect(part.width).toBe(260);
    for (const x of [0, 50, 259]) expect(at(part, x, 3)).toEqual(at(whole, x + 100, 3));
  });
});
