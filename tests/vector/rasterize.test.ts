// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Resvg } from "@resvg/resvg-js";
import { expect, it } from "vitest";
import { normalizeVector } from "../../src/build/vectorSvg.js";
import { rasterizeVector } from "../../src/engine/core/textures/rasterizeVector.js";
import { VectorOp, type VectorData, type VectorPath } from "../../src/vector.js";

const { Move, Line, Quad, Cubic, Close } = VectorOp;

function path(commands: number[], rule: VectorPath["rule"] = "nonzero", fill: number | null = null, opacity = 1): VectorPath {
  return { commands: new Float64Array(commands), rule, fill, opacity };
}

function pixel(paths: VectorPath[]): number[] {
  return Array.from(rasterizeVector({ viewBox: [0, 0, 1, 1], paths }, 1, 1));
}

function rect(x0: number, y0: number, x1: number, y1: number): number[] {
  return [Move, x0, y0, Line, x1, y0, Line, x1, y1, Line, x0, y1, Close];
}

it("integrates the union for nonzero and the exclusive area for evenodd", () => {
  const a = rect(0, 0, 0.75, 1);
  const b = rect(0.25, 0, 1, 1);
  expect(pixel([path([...a, ...b])])).toEqual([255, 255, 255, 255]);
  expect(pixel([path([...a, ...b], "evenodd")])).toEqual([128, 128, 128, 128]);
  expect(pixel([path([...a, ...rect(1, 0, 0.25, 1)])])).toEqual([128, 128, 128, 128]);
});

it("resolves coincident edges without extra coverage", () => {
  const a = rect(0, 0, 1, 1);
  expect(pixel([path([...a, ...a])])).toEqual([255, 255, 255, 255]);
  expect(pixel([path([...a, ...a], "evenodd")])).toEqual([0, 0, 0, 0]);
  expect(pixel([path([...a, ...rect(1, 0, 0, 1)])])).toEqual([0, 0, 0, 0]);
});

it("splits a self-crossing contour inside a pixel row", () => {
  const hourglass = [Move, 0, 0, Line, 1, 1, Line, 1, 0, Line, 0, 1];
  expect(pixel([path(hourglass)])).toEqual([128, 128, 128, 128]);
  expect(pixel([path(hourglass, "evenodd")])).toEqual([128, 128, 128, 128]);
});

it("composites paths in order with coverage and opacity in premultiplied space", () => {
  const red = path(rect(0, 0, 0.25, 1), "nonzero", 0xff0000, 0.5);
  const blue = path(rect(0, 0, 0.5, 1), "nonzero", 0x0000ff, 0.5);
  expect(pixel([red, blue])).toEqual([24, 0, 64, 88]);
  expect(pixel([blue, red])).toEqual([32, 0, 56, 88]);
});

it("rounds once after compositing layers whose individual coverage is below one byte", () => {
  const layer = path(rect(0, 0, 1, 1), "nonzero", 0x20a0ff, 0.001);
  expect(pixel(Array<VectorPath>(32).fill(layer))).toEqual([1, 5, 8, 8]);
});

it("draws tint as white and maps an offset viewBox independently on each axis", () => {
  const square: VectorData = { viewBox: [10, 20, 3, 3], paths: [path(rect(10, 21.5, 12, 23))] };
  expect(Array.from(rasterizeVector(square, 3, 2))).toEqual([
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    255, 255, 255, 255, 255, 255, 255, 255, 0, 0, 0, 0,
  ]);
});

it("keeps the coverage of a curve whose endpoints coincide", () => {
  const loop = path([Move, 0, 0, Cubic, 2, 0, 0, 2, 0, 0, Close]);
  const alpha = pixel([loop])[3];
  expect(Math.abs(alpha - 255 * 0.6)).toBeLessThan(8);
});

it("closes each open filled subpath, including an open quadratic", () => {
  const curve = path([Move, 0, 0, Quad, 0.5, 1, 1, 0, Move, 1, 1]);
  expect(Math.abs(pixel([curve])[3] - 255 / 3)).toBeLessThan(4);
});

const require = createRequire(import.meta.url);
const cases = [
  ["television-thin", require.resolve("@phosphor-icons/core/assets/thin/television-thin.svg")],
  ["film-strip-thin", require.resolve("@phosphor-icons/core/assets/thin/film-strip-thin.svg")],
  ["gear-thin", require.resolve("@phosphor-icons/core/assets/thin/gear-thin.svg")],
  ["tag-duotone", require.resolve("@phosphor-icons/core/assets/duotone/tag-duotone.svg")],
  ["nixos", require.resolve("simple-icons/icons/nixos.svg")],
  ["evenodd", new URL("./fixtures/evenodd.svg", import.meta.url)],
] as const;

function referencePixels(svg: string, size: number): Uint8Array {
  // At target size resvg's AA quantizes edge coverage in visible steps. Box-filter a
  // larger render to compare area estimates rather than the two AA sample grids.
  const scale = 16;
  const side = size * scale;
  const image = new Resvg(svg, {
    fitTo: { mode: "width", value: side },
    font: { loadSystemFonts: false },
  }).render();
  expect([image.width, image.height]).toEqual([side, side]);
  const source = image.pixels;
  const result = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const p = (y * size + x) * 4;
      for (let c = 0; c < 4; c++) {
        let sum = 0;
        for (let dy = 0; dy < scale; dy++) {
          const start = ((y * scale + dy) * side + x * scale) * 4 + c;
          for (let dx = 0; dx < scale; dx++) sum += source[start + dx * 4];
        }
        result[p + c] = Math.round(sum / (scale * scale));
      }
    }
  }
  return result;
}

it.each(cases)("matches box-filtered resvg coverage for %s at five sizes", (name, file) => {
  const svg = readFileSync(file, "utf8");
  const vector: VectorData = normalizeVector(svg, String(file));
  // The runtime treats both SVG's implicit fill and currentColor as tint white.
  const white = svg.replace(/<svg\b[^>]*>/, (root) => /\sfill=/.test(root)
    ? root.replace('fill="currentColor"', 'fill="#fff"')
    : root.replace(/>$/, ' fill="#fff">'));
  const results = [16, 24, 37, 64, 177].map((size) => {
    const actual = rasterizeVector(vector, size, size);
    const expected = referencePixels(white, size);
    let sum = 0;
    let max = 0;
    for (let i = 0; i < actual.length; i++) {
      const error = Math.abs(actual[i] - expected[i]);
      sum += error;
      max = Math.max(max, error);
    }
    return { size, mean: sum / actual.length, max };
  });
  const report = `${name}, per-channel error out of 255: ${results.map(({ size, mean, max }) =>
    `${size}px mean=${mean.toFixed(3)} max=${max}`).join("; ")}`;
  expect(Math.max(...results.map(({ mean }) => mean)), report).toBeLessThanOrEqual(1);
  expect(Math.max(...results.map(({ max }) => max)), report).toBeLessThanOrEqual(12);
});
