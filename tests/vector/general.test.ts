// SPDX-License-Identifier: Apache-2.0

import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { describe, expect, it } from "vitest";
import { normalizeGeneralSvg } from "../../src/build/generalSvg.js";
import { normalizeVector } from "../../src/build/vectorSvg.js";

const svg = (body: string, attrs = `viewBox="0 0 24 16"`) =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${body}</svg>`;
const render = (source: string) => new Resvg(source, { font: { loadSystemFonts: false }, logLevel: "off" }).render();

async function expectRoundTrip(source: string) {
  const result = await normalizeGeneralSvg(source, "round-trip.svg");
  const expected = render(source);
  const actual = render(result.svg);
  expect([actual.width, actual.height]).toEqual([expected.width, expected.height]);
  expect(actual.pixels.equals(expected.pixels)).toBe(true);
  expect(actual.pixels.some((value, i) => i % 4 === 3 && value > 0)).toBe(true);
  return result;
}

describe("normalizeGeneralSvg", () => {
  it("round-trips strokes, gradients, patterns, masks, clips, filters and symbol instances", async () => {
    const result = await expectRoundTrip(svg(`
      <defs>
        <symbol id="dot" viewBox="0 0 4 4"><circle cx="2" cy="2" r="2"/></symbol>
        <linearGradient id="linear"><stop stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient>
        <radialGradient id="radial"><stop stop-color="white"/><stop offset="1" stop-color="black"/></radialGradient>
        <pattern id="dots" patternUnits="userSpaceOnUse" width="4" height="4">
          <use href="#dot" width="4" height="4" fill="url(#linear)"/>
        </pattern>
        <mask id="mask"><rect width="24" height="16" fill="url(#radial)"/></mask>
        <clipPath id="clip"><circle cx="8" cy="8" r="7"/></clipPath>
        <filter id="shadow"><feDropShadow dx="1" dy="1" stdDeviation="1"/></filter>
      </defs>
      <g clip-path="url(#clip)" filter="url(#shadow)">
        <rect width="24" height="16" fill="url(#dots)" mask="url(#mask)"/>
        <path d="M2 2H14" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2"/>
      </g>`, `width="32" height="16" viewBox="0 0 24 16" preserveAspectRatio="xMaxYMid meet" fill="white" color="white"`));
    expect(result.viewBox).toEqual([0, 0, 32, 16]);
    for (const tag of ["linearGradient", "radialGradient", "pattern", "clipPath", "mask", "feDropShadow"]) {
      expect(result.svg).toContain(`<${tag} `);
    }
    expect(result.svg).toContain(`stroke="#ffffff"`);
    expect(result.svg).not.toMatch(/<(?:use|symbol)\b/);
  });

  it("preserves a quoted local filter reference in a stylesheet", async () => {
    const source = svg(`
      <style>circle { filter: url("#blur") }</style>
      <defs><filter id="blur"><feGaussianBlur stdDeviation="1"/></filter></defs>
      <circle cx="12" cy="8" r="4" fill="red"/>`);
    const result = await normalizeGeneralSvg(source);
    expect(render(result.svg).pixels).toEqual(render(source.replace(`url("#blur")`, "url(#blur)")).pixels);
  });

  it("uses white defaults while honoring styles, currentColor overrides, and authored fills", async () => {
    const { svg: result, viewBox } = await normalizeGeneralSvg(svg(`
      <style>g > .accent { color: red; stroke: currentColor; fill: rebeccapurple }</style>
      <g><rect class="accent" width="3" height="4"/><rect x="10" width="3" height="4"/>
        <rect x="15" width="3" height="4" style="fill: rgb(0 255 0 / 50%)"/>
      </g>`, `width="24.5" height="12.25"`));
    expect(viewBox).toEqual([0, 0, 24.5, 12.25]);
    expect(result).toContain(`fill="#663399" stroke="#ff0000"`);
    expect(result).toContain(`fill="#ffffff"`);
    expect(result).toContain(`fill="#00ff00" fill-opacity="0.5019608"`);
    const authored = await normalizeGeneralSvg(svg(`<path d="M0 0H8V8Z" stroke="currentColor"/>`, `width="8" height="8" color="blue" fill="red"`));
    expect(authored.svg).toContain(`fill="#ff0000" stroke="#0000ff"`);
  });

  it("keeps an explicit letterboxed viewport out of the path fast lane", async () => {
    const source = svg(`<rect width="16" height="16" fill="red"/>`, `width="24" height="16" viewBox="0 0 16 16"`);
    expect(() => normalizeVector(source)).toThrow(/viewport.*aspect ratio/);
    const result = await expectRoundTrip(source);
    expect(result.viewBox).toEqual([0, 0, 24, 16]);
  });

  it("embeds a PNG and recursively normalizes an SVG data image", async () => {
    const inner = svg(`<rect width="4" height="4" fill="blue"/>`, `width="4" height="4"`);
    const png = render(inner).asPng().toString("base64");
    const result = await expectRoundTrip(svg(`
      <image href="data:image/png;base64,${png}" width="4" height="4"/>
      <image href="data:image/svg+xml;base64,${Buffer.from(inner).toString("base64")}" x="8" width="4" height="4"/>`));
    expect(result.svg).toContain("data:image/png;base64,");
    const embedded = /data:image\/svg\+xml;base64,\s*([^\s"]+)/.exec(result.svg)?.[1];
    expect(embedded).toBeDefined();
    expect(Buffer.from(embedded!, "base64").toString()).toContain(`<path fill="#0000ff"`);
  });

  it.each([
    [`<script/>`, /unsupported element <script>/],
    [`<g onclick="x()"/>`, /unsupported attribute onclick/],
    [`<foreignObject/>`, /unsupported element <foreignObject>/],
    [`<animate attributeName="fill"/>`, /unsupported element <animate>/],
    [`<set attributeName="fill" to="red"/>`, /unsupported element <set>/],
    [`<image href="https://example.invalid/a.png"/>`, /external images/],
    [`<image href="file:///tmp/private.png"/>`, /external images/],
    [`<image href="data:image/gif;base64,AAAA"/>`, /static embedded/],
    [`<image href="data:image/png;base64,AAAA"/>`, /invalid PNG/],
    [`<image href="data:image/svg+xml,${encodeURIComponent(svg(`<image href="external.png"/>`))}"/>`, /external images/],
    [`<use href="elsewhere.svg#icon"/>`, /same-document/],
    [`<use href="#missing"/>`, /missing reference #missing/],
    [`<svg xml:base="https://example.invalid/"/>`, /unsupported attribute xml:base/],
    [`<path fill="url(https://example.invalid/a.svg#paint)"/>`, /same-document/],
    [`<style>@import "remote.css";</style>`, /at-rules/],
    [`<style>@font-face { font-family: remote; src: url(x.otf) }</style>`, /at-rules/],
    [`<style>path:hover { fill: white }</style>`, /unsupported CSS selector/],
    [`<path style="filter: url(https://example.invalid/a.svg#blur)"/>`, /same-document/],
    [`<path vector-effect="non-scaling-stroke"/>`, /unsupported attribute vector-effect/],
    [`<radialGradient fr="25%"/>`, /radial-gradient focal radius/],
    [`<path transform="perspective(20)"/>`, /unsupported SVG transform/],
    [`<path style="transform: translate(10px)"/>`, /unsupported CSS property transform/],
    [`<path style="fill: blue !important"/>`, /unsupported CSS declaration/],
    [`<text>Hello</text>`, /requires explicit local.*fontFiles/],
  ] as const)("rejects unsupported or nonstatic source: %s", async (body, reason) => {
    await expect(normalizeGeneralSvg(svg(body), "invalid.svg")).rejects.toThrow(reason);
  });

  it("qualifies diagnostics for XML processing and cannot use missing fonts", async () => {
    await expect(normalizeGeneralSvg(`<?xml-stylesheet href="remote.css"?>${svg("")}`, "style.svg"))
      .rejects.toThrow(/style\.svg.*xml-stylesheet/);
    await expect(normalizeGeneralSvg(`<!DOCTYPE svg SYSTEM "local.dtd">${svg("")}`, "doctype.svg"))
      .rejects.toThrow(/doctype\.svg.*DOCTYPE/);
    await expect(normalizeGeneralSvg(svg(`<text>Hello</text>`), "font.svg", { fontFiles: ["./no-such-font.ttf"] }))
      .rejects.toThrow(/font\.svg.*no-such-font\.ttf/);
    await expect(normalizeGeneralSvg(svg(`<text>Hello</text>`), "font.svg", { fontFiles: [fileURLToPath(import.meta.url)] }))
      .rejects.toThrow(/font\.svg.*SVG font must be/);
  });
});
