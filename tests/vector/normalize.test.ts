// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { normalizeVector } from "../../src/build/vectorSvg.js";
import { VectorOp } from "../../src/vector.js";

const { Move, Line, Quad, Cubic, Close } = VectorOp;
const svg = (body: string, attrs = "") => `<svg viewBox="-4 -2 32 24" ${attrs}>${body}</svg>`;
const rect = `<rect width="8" height="6"/>`;

describe("normalizeVector", () => {
  it("encodes relative, axis-aligned and smooth commands as absolute opcodes", () => {
    const result = normalizeVector(svg(`<path d="m2 3h4v5q1 2 3 4t4 6c1 1 2 2 3 3s5 5 6 6z"/>`));
    expect(result).toEqual({ viewBox: [-4, -2, 32, 24], paths: [{
      commands: [Move, 2, 3, Line, 6, 3, Line, 6, 8, Quad, 7, 10, 9, 12,
        Quad, 11, 14, 13, 18, Cubic, 14, 19, 15, 20, 16, 21, Cubic, 17, 22, 21, 26, 22, 27, Close],
      rule: "nonzero", opacity: 1, fill: null,
    }] });
  });

  it("expands arcs without reflecting their generated control points in S", () => {
    const result = normalizeVector(svg(`<path d="M0 0A4 4 0 0 1 4 4s1 2 3 4"/>`));
    const ops = Array.from(result.paths[0].commands);
    expect(ops.slice(0, 4)).toEqual([Move, 0, 0, Cubic]);
    expect(ops[8]).toBeCloseTo(4);
    expect(ops[9]).toBeCloseTo(4);
    expect(ops.slice(10)).toEqual([Cubic, 4, 4, 5, 6, 7, 8]);
  });

  it("bakes nested transforms in SVG order", () => {
    const { paths } = normalizeVector(svg(`
      <g transform="translate(10,20), scale(2)">
        <line transform="rotate(90 1 1)" x1="2" y1="1" x2="2" y2="3"/>
        <path transform="matrix(1 0 0 1 2 3) skewX(45) skewY(45)" d="M1 1H2"/>
      </g>`));
    expect(Array.from(paths[0].commands)).toEqual([Move, 12, 24, Line, 8, 24]);
    const second = Array.from(paths[1].commands);
    expect(second[0]).toBe(Move);
    expect(second[1]).toBeCloseTo(20);
    expect(second[2]).toBeCloseTo(30);
    expect(second[3]).toBe(Line);
    expect(second[4]).toBeCloseTo(24);
    expect(second[5]).toBeCloseTo(32);
  });

  it("converts shape elements, including omitted and clamped corner radii", () => {
    const { paths } = normalizeVector(svg(`
      <rect x="1px" y="2" width="4" height="8"/>
      <rect width="4" height="8" rx="5"/>
      <circle cx="6" cy="7" r="3"/>
      <ellipse cx="6" cy="7" rx="4" ry="2"/>
      <polygon points="0,0 8-1 4,5"/>
      <polyline points="0,0 8,0 4,5"/>`));
    const all = paths.map(path => Array.from(path.commands));
    expect(all[0]).toEqual([Move, 1, 2, Line, 5, 2, Line, 5, 10, Line, 1, 10, Close]);
    expect(all[1].slice(0, 7)).toEqual([Move, 2, 0, Line, 2, 0, Cubic]);
    expect(all[1][11]).toBeCloseTo(4);
    expect(all[1][12]).toBeCloseTo(4);
    expect(all[1].at(-1)).toBe(Close);
    expect(all[2].slice(0, 4)).toEqual([Move, 9, 7, Cubic]);
    expect(all[3].slice(0, 4)).toEqual([Move, 10, 7, Cubic]);
    expect(all[3][8]).toBeCloseTo(6);
    expect(all[3][9]).toBeCloseTo(5);
    expect(all[4]).toEqual([Move, 0, 0, Line, 8, -1, Line, 4, 5, Close]);
    expect(all[5]).toEqual([Move, 0, 0, Line, 8, 0, Line, 4, 5]);
  });

  it("preserves paint inheritance, CSS overrides and evenodd contours", () => {
    const { paths } = normalizeVector(svg(`
      <title>Shape &amp; hole</title>
      <g fill="rebeccapurple" fill-opacity="50%" fill-rule="evenodd">
        <path d="M0 0V10H10V0ZM2 2V8H8V2Z"/>
        <rect width="2" height="3" fill="red" style="fill: rgb(0% 100% 0% / 50%); opacity: 40%; fill-opacity: 1"/>
        <rect width="2" height="3" fill="CurrentColor"/>
      </g>
      <g fill="none"><rect width="1" height="1"/><rect width="1" height="1" fill="#19bf"/></g>
      <rect width="1" height="1" fill="hsl(0.5turn 100% 50% / 25%)"/>`, `preserveAspectRatio="xMidYMid meet"`));
    expect(paths.map(({ fill, rule, opacity }) => [fill, rule, opacity])).toEqual([
      [0x663399, "evenodd", 0.5], [0x00ff00, "evenodd", 0.2], [null, "evenodd", 0.5],
      [0x1199bb, "nonzero", 1], [0x00ffff, "nonzero", 0.25],
    ]);
    expect(Array.from(paths[0].commands).filter((_, i) => i === 12 || i === 25)).toEqual([Close, Close]);
  });

  it("flattens group opacity only when the group produces a single painted path", () => {
    const { paths } = normalizeVector(svg(`
      <g opacity="0">${rect}${rect}</g>
      <g opacity=".5"><g opacity=".4">${rect}</g><path fill="none" d="M0 0L1 0L1 1Z"/></g>
      <rect width="1" height="1" fill="#0008"/>`));
    expect(paths.map(path => path.opacity)).toEqual([0.2, 136 / 255]);
  });

  it.each([
    [`<path d="M0 0" stroke="red"/>`, /stroke/],
    [`<rect style="stroke-width: 3"/>`, /stroke-width/],
    [`<linearGradient id="l"/>`, /linearGradient/],
    [`<pattern id="p"/>`, /pattern/],
    [`<rect fill="url(#l)"/>`, /fill.*url/],
    [`<rect clip-path="url(#clip)"/>`, /clip-path/],
    [`<g mask="url(#mask)"/>`, /mask/],
    [`<g filter="url(#blur)"/>`, /filter/],
    [`<text>hi</text>`, /<text>/],
    [`<image href="https://example.com/image.png"/>`, /<image>/],
    [`<use href="#a"/>`, /<use>/],
    [`<style>path { fill: red; }</style>`, /<style>/],
    [`<rect class="colored"/>`, /class/],
    [`<rect style="fill: var(--brand)"/>`, /fill.*var/],
    [`<rect style="fill: red !important"/>`, /style.*important/],
    [`<g opacity=".4">${rect}${rect}</g>`, /group opacity.*compositing/],
    [`<g opacity="0"><rect stroke="red"/></g>`, /stroke/],
    [`<path d="M0 0 L5"/>`, /invalid path data/],
    [`<path d="M0 0 L1e999 1"/>`, /finite/],
    [`<rect width="8%"/>`, /width.*8%/],
    [`<g transform="translate(6potatoes)"/>`, /transform translate/],
    [`<g transform="rotate(90, 1)"/>`, /transform rotate/],
    [`<g transform="matrix(1 0 0 1 0 0),"/>`, /trailing comma/],
    [`<g transform="translate(6) unknown(3)"/>`, /transform.*unknown/],
    [`<rect></g>`, /end tag/],
  ] as const)("rejects unsupported or malformed SVG: %s", (body, reason) => {
    expect(() => normalizeVector(svg(body), "badge.svg")).toThrow(/badge\.svg/);
    expect(() => normalizeVector(svg(body), "badge.svg")).toThrow(reason);
  });

  it("rejects alternate viewBox fitting, invalid viewBoxes and external XML styles", () => {
    for (const fitting of ["none", "xMinYMin meet", "xMidYMid slice"]) {
      expect(() => normalizeVector(svg(rect, `preserveAspectRatio="${fitting}"`), "badge.svg"))
        .toThrow(/badge\.svg.*preserveAspectRatio/);
    }
    expect(() => normalizeVector(`<svg viewBox="0 0 8 0">${rect}</svg>`)).toThrow(/viewBox/);
    expect(() => normalizeVector(`<svg viewBox="0,0,,8,8">${rect}</svg>`)).toThrow(/viewBox/);
    expect(() => normalizeVector(`<?xml-stylesheet href="remote.css"?>${svg(rect)}`)).toThrow(/xml-stylesheet/);
    expect(() => normalizeVector(`<!DOCTYPE svg SYSTEM "remote.dtd">${svg(rect)}`)).toThrow(/DOCTYPE/);
  });
});
