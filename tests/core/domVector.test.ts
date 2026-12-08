// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom

import { expect, it, vi } from "vitest";
import { DOMRendererMain } from "../../src/core/dom-renderer/domRenderer.js";
import { defineVector, VectorOp, type SvgVectorData } from "../../src/vector.js";

const vector = defineVector({
  viewBox: [-2, 1, 20, 10],
  paths: [
    {
      commands: new Float32Array([
        VectorOp.Move, -2, 1,
        VectorOp.Line, 3, 4,
        VectorOp.Quad, 5, 6, 7, 8,
        VectorOp.Cubic, 9, 10, 11, 12, 13, 14,
        VectorOp.Close,
      ]),
      rule: "evenodd",
      opacity: 0.25,
      fill: null,
    },
    { commands: [VectorOp.Move, 0, 2, VectorOp.Line, 3, 4], rule: "nonzero", opacity: 1, fill: 0x80ff40 },
  ],
});

const svgMarkup = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 1 20 10"><title>Étoile</title><defs><linearGradient id="gradient"><stop stop-color="#80ff40"/></linearGradient></defs><circle cx="3" cy="5" r="3" fill="url(#gradient)"/></svg>';

it("paints normalized paths in order behind child nodes and tints without rebuilding them", () => {
  const renderer = new DOMRendererMain({}, document.createElement("div"));
  try {
    const node = renderer.createNode({ parent: renderer.root, w: 40, h: 40, vector });
    const child = renderer.createNode({ parent: node, zIndex: 0 });
    const svg = node.div!.querySelector("svg")!;
    const [first, second] = svg.querySelectorAll("path");
    expect(node.div!.firstChild).toBe(svg);
    expect(svg.nextSibling).toBe(child.div);
    expect(svg.namespaceURI).toBe("http://www.w3.org/2000/svg");
    expect(svg.getAttribute("viewBox")).toBe("-2 1 20 10");
    expect(svg.getAttribute("preserveAspectRatio")).toBe("none");
    expect(svg.getAttribute("width")).toBe("100%");
    expect(svg.getAttribute("height")).toBe("100%");
    expect(first.namespaceURI).toBe(svg.namespaceURI);
    expect(first.getAttribute("d")).toBe("M -2 1 L 3 4 Q 5 6 7 8 C 9 10 11 12 13 14 Z");
    expect(first.getAttribute("fill-rule")).toBe("evenodd");
    expect(first.getAttribute("fill-opacity")).toBe("0.25");
    expect(first.getAttribute("fill")).toBe("rgb(255,255,255)");
    expect(second.getAttribute("d")).toBe("M 0 2 L 3 4");
    expect(second.getAttribute("fill")).toBe("rgb(128,255,64)");
    expect(node.div!.style.backgroundColor).toBe("");

    node.w = 60;
    node.color = 0x4080ff80;
    expect(node.div!.style.width).toBe("60px");
    expect(svg.firstChild).toBe(first);
    expect(first.getAttribute("fill")).toBe("rgb(64,128,255)");
    expect(second.getAttribute("fill")).toBe("rgb(32,128,64)");
    expect(Number(svg.getAttribute("opacity"))).toBeCloseTo(128 / 255);

    node.color = 0;
    expect(svg.getAttribute("opacity")).toBe("0");

    node.textureOptions = { resizeMode: { type: "contain", y: 0.75 } };
    expect(svg.getAttribute("height")).toBe("30");
    expect(svg.style.top).toBe("7.5px");

    node.textureOptions = { resizeMode: { type: "cover", clipX: 0.25 } };
    expect(svg.getAttribute("height")).toBe("100%");
    expect(svg.getAttribute("viewBox")).toBe("-0.75 1 15 10");

    node.textureOptions = { flipX: true, resizeMode: { type: "cover", clipX: 0.25 } };
    expect(first.getAttribute("transform")).toBe("translate(13.5 0) scale(-1 1)");
    node.textureOptions = {};
    expect(first.hasAttribute("transform")).toBe(false);
  } finally {
    renderer.destroy();
  }
});

it("isolates static SVG as an image and tints and flips it within the fitted viewport", () => {
  const renderer = new DOMRendererMain({}, document.createElement("div"));
  const rasterize = vi.fn(() => new Uint8Array(0));
  const source: SvgVectorData = { viewBox: vector.viewBox, svg: svgMarkup, rasterize };
  try {
    const node = renderer.createNode({ parent: renderer.root, w: 60, h: 40, vector: source });
    const svg = node.div!.querySelector("svg")!;
    const image = svg.querySelector("image")!;
    const url = image.getAttribute("href")!;
    expect(url).toBe(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`);
    expect(image.getAttributeNS("http://www.w3.org/1999/xlink", "href")).toBe(url);
    expect(svg.querySelector("circle, linearGradient, title")).toBeNull();
    expect(image.getAttribute("x")).toBe("-2");
    expect(image.getAttribute("width")).toBe("20");
    expect(svg.getAttribute("preserveAspectRatio")).toBe("none");
    expect(image.hasAttribute("filter")).toBe(false);

    node.color = 0x4080ff80;
    const matrix = svg.querySelector("feColorMatrix")!;
    const filter = matrix.parentElement!;
    expect(filter.getAttribute("color-interpolation-filters")).toBe("sRGB");
    expect(image.getAttribute("filter")).toBe(`url(#${filter.id})`);
    expect(matrix.getAttribute("values")!.split(" ").map(Number)).toEqual([
      64 / 255, 0, 0, 0, 0,
      0, 128 / 255, 0, 0, 0,
      0, 0, 1, 0, 0,
      0, 0, 0, 1, 0,
    ]);
    expect(Number(svg.getAttribute("opacity"))).toBeCloseTo(128 / 255);
    const other = renderer.createNode({ parent: renderer.root, w: 60, h: 40, vector: source, color: 0xff80ffff });
    expect(other.div!.querySelector("image")!.getAttribute("filter")).not.toBe(image.getAttribute("filter"));

    node.textureOptions = { flipY: true, resizeMode: { type: "contain", y: 0.75 } };
    expect(svg.getAttribute("height")).toBe("30");
    expect(svg.style.top).toBe("7.5px");
    expect(image.getAttribute("transform")).toBe("translate(0 12) scale(1 -1)");
    node.textureOptions = { flipX: true, resizeMode: { type: "cover", clipX: 0.25 } };
    expect(svg.getAttribute("viewBox")).toBe("-0.75 1 15 10");
    expect(image.getAttribute("transform")).toBe("translate(13.5 0) scale(-1 1)");
    expect(image.getAttribute("href")).toBe(url);
    expect(rasterize).not.toHaveBeenCalled();

    node.color = 0xffffff80;
    node.textureOptions = {};
    expect(image.hasAttribute("filter")).toBe(false);
    expect(image.hasAttribute("transform")).toBe(false);
    expect(Number(svg.getAttribute("opacity"))).toBeCloseTo(128 / 255);
  } finally {
    renderer.destroy();
  }
});

it("releases images while a vector overrides src and resumes only the current image", () => {
  const renderer = new DOMRendererMain({}, document.createElement("div"));
  const setSrc = vi.spyOn(HTMLImageElement.prototype, "src", "set");
  try {
    const node = renderer.createNode({ parent: renderer.root, w: 24, h: 24, vector, src: "/initial.png" });
    expect(setSrc).not.toHaveBeenCalled();
    expect(node.div!.querySelector("img")).toBeNull();

    node.vector = null;
    expect(setSrc).toHaveBeenCalledExactlyOnceWith("/initial.png");
    const image = node.div!.querySelector("img")!;
    const loaded = vi.fn();
    node.on("loaded", loaded);
    setSrc.mockClear();

    node.vector = vector;
    expect(image.parentNode).toBeNull();
    expect(image.hasAttribute("src")).toBe(false);
    image.dispatchEvent(new Event("load"));
    expect(loaded).not.toHaveBeenCalled();

    const first = node.div!.querySelector("svg")!;
    node.vector = { viewBox: vector.viewBox, svg: svgMarkup, rasterize: () => new Uint8Array(0) };
    expect(first.parentNode).toBeNull();
    expect(node.div!.querySelector("svg image")).not.toBeNull();
    node.src = "/latest.png";
    expect(setSrc).not.toHaveBeenCalled();
    expect(node.div!.querySelector("img")).toBeNull();

    node.vector = null;
    expect(node.div!.querySelector("svg")).toBeNull();
    expect(setSrc).toHaveBeenCalledExactlyOnceWith("/latest.png");

    node.vector = vector;
    const last = node.div!.querySelector("svg")!;
    renderer.destroy();
    expect(last.parentNode).toBeNull();
  } finally {
    setSrc.mockRestore();
    renderer.destroy();
  }
});
