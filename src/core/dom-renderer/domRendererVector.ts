// SPDX-License-Identifier: Apache-2.0

import { VectorOp, type VectorData } from "../../vector.js";
import type { IRendererNodeProps } from "./domRendererTypes.js";

const svgNamespace = "http://www.w3.org/2000/svg";
const xlinkNamespace = "http://www.w3.org/1999/xlink";
let nextFilterId = 0;

const pathOps = {
  [VectorOp.Move]: ["M", 2],
  [VectorOp.Line]: ["L", 2],
  [VectorOp.Quad]: ["Q", 4],
  [VectorOp.Cubic]: ["C", 6],
  [VectorOp.Close]: ["Z", 0],
} as const;

function pathData(commands: ArrayLike<number>): string {
  const parts: (string | number)[] = [];
  for (let i = 0; i < commands.length;) {
    const [op, count] = pathOps[commands[i++] as VectorOp];
    parts.push(op);
    for (let j = 0; j < count; j++) parts.push(commands[i++]);
  }
  return parts.join(" ");
}

export class DOMVector {
  readonly svg: SVGSVGElement;
  private readonly paths: SVGPathElement[] = [];
  private readonly image?: SVGImageElement;
  private imageTint?: { id: string; matrix: SVGFEColorMatrixElement };
  private color?: number;
  private transform = "";

  constructor(doc: Document, readonly source: VectorData) {
    const svg = this.svg = doc.createElementNS(svgNamespace, "svg");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.setAttribute("preserveAspectRatio", "none");
    if ("svg" in source) {
      const image = this.image = doc.createElementNS(svgNamespace, "image");
      const [x, y, w, h] = source.viewBox;
      image.setAttribute("x", String(x));
      image.setAttribute("y", String(y));
      image.setAttribute("width", String(w));
      image.setAttribute("height", String(h));
      image.setAttribute("preserveAspectRatio", "none");
      // SVG image mode keeps the source out of the live document.
      const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(source.svg);
      image.setAttribute("href", url);
      image.setAttributeNS(xlinkNamespace, "xlink:href", url);
      svg.appendChild(image);
      return;
    }
    for (const path of source.paths) {
      const element = doc.createElementNS(svgNamespace, "path");
      element.setAttribute("d", pathData(path.commands));
      element.setAttribute("fill-rule", path.rule);
      element.setAttribute("fill-opacity", String(path.opacity));
      svg.appendChild(element);
      this.paths.push(element);
    }
  }

  layout(
    w: number,
    h: number,
    options: IRendererNodeProps["textureOptions"],
    radiusStyle: string,
  ): void {
    const mode = options?.resizeMode;
    let [x, y, viewW, viewH] = this.source.viewBox;
    let width = "100%";
    let height = "100%";
    let left = 0;
    let top = 0;
    if (w > 0 && h > 0 && viewW > 0 && viewH > 0 && mode) {
      const sx = w / viewW;
      const sy = h / viewH;
      if (mode.type === "contain") {
        if (sx < sy) {
          const fittedH = viewH * sx;
          height = String(fittedH);
          top = (h - fittedH) * (mode.y ?? 0.5);
        } else {
          const fittedW = viewW * sy;
          width = String(fittedW);
          left = (w - fittedW) * (mode.x ?? 0.5);
        }
      } else if (mode.type === "cover") {
        // A cropped viewBox preserves arbitrary clip offsets, unlike SVG's three alignments.
        if (sx < sy) {
          const fittedW = w / sy;
          x += (viewW - fittedW) * Math.max(0, Math.min(1, mode.clipX ?? 0.5));
          viewW = fittedW;
        } else {
          const fittedH = h / sx;
          y += (viewH - fittedH) * Math.max(0, Math.min(1, mode.clipY ?? 0.5));
          viewH = fittedH;
        }
      }
    }
    const style = `position: absolute; top: ${top}px; left: ${left}px; z-index: -1; display: block; pointer-events: none; overflow: hidden;${radiusStyle}`;
    this.setAttribute("style", style);
    this.setAttribute("width", width);
    this.setAttribute("height", height);
    this.setAttribute("viewBox", `${x} ${y} ${viewW} ${viewH}`);

    const { flipX, flipY } = options ?? {};
    const transform = flipX || flipY
      ? `translate(${flipX ? 2 * x + viewW : 0} ${flipY ? 2 * y + viewH : 0}) scale(${flipX ? -1 : 1} ${flipY ? -1 : 1})`
      : "";
    if (this.transform !== transform) {
      this.transform = transform;
      if (this.image) this.setTransform(this.image);
      else for (const path of this.paths) this.setTransform(path);
    }
  }

  private setTransform(element: SVGElement): void {
    if (this.transform) element.setAttribute("transform", this.transform);
    else element.removeAttribute("transform");
  }

  private setAttribute(name: string, value: string): void {
    if (this.svg.getAttribute(name) !== value) this.svg.setAttribute(name, value);
  }

  tint(color: number): void {
    if (color === this.color) return;
    this.color = color;
    // Node color alpha modulates the composited image, not each overlapping path.
    this.svg.setAttribute("opacity", String((color & 0xff) / 255));
    const r = color >>> 24;
    const g = (color >>> 16) & 0xff;
    const b = (color >>> 8) & 0xff;
    const source = this.source;
    if ("svg" in source) {
      this.tintImage(this.image!, r, g, b);
      return;
    }
    for (let i = 0; i < this.paths.length; i++) {
      const fill = source.paths[i].fill ?? 0xffffff;
      const red = Math.round(r * ((fill >>> 16) & 0xff) / 255);
      const green = Math.round(g * ((fill >>> 8) & 0xff) / 255);
      const blue = Math.round(b * (fill & 0xff) / 255);
      this.paths[i].setAttribute("fill", `rgb(${red},${green},${blue})`);
    }
  }

  private tintImage(image: SVGImageElement, r: number, g: number, b: number): void {
    if (r === 255 && g === 255 && b === 255) {
      image.removeAttribute("filter");
      return;
    }
    let tint = this.imageTint;
    if (!tint) {
      const doc = image.ownerDocument;
      const id = `svelte-tv-vector-tint-${++nextFilterId}`;
      const defs = doc.createElementNS(svgNamespace, "defs");
      const filter = doc.createElementNS(svgNamespace, "filter");
      const matrix = doc.createElementNS(svgNamespace, "feColorMatrix");
      filter.setAttribute("id", id);
      filter.setAttribute("color-interpolation-filters", "sRGB");
      filter.setAttribute("x", "0%");
      filter.setAttribute("y", "0%");
      filter.setAttribute("width", "100%");
      filter.setAttribute("height", "100%");
      matrix.setAttribute("type", "matrix");
      filter.appendChild(matrix);
      defs.appendChild(filter);
      this.svg.insertBefore(defs, image);
      tint = this.imageTint = { id, matrix };
    }
    tint.matrix.setAttribute("values", `${r / 255} 0 0 0 0 0 ${g / 255} 0 0 0 0 0 ${b / 255} 0 0 0 0 0 1 0`);
    image.setAttribute("filter", `url(#${tint.id})`);
  }
}
