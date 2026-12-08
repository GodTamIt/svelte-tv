// SPDX-License-Identifier: Apache-2.0
import { VectorOp, type PathVectorData, type VectorPath } from "../../../vector.js";

const Y0 = 0;
const Y1 = 1;
const X0 = 2;
const SLOPE = 3;
const WIND = 4;
const STRIDE = 5;
// Keep flattening error below the coverage differences at thin icon edges.
const FLATNESS_SQUARED = 1 / (32 * 32);

function grow(buffer: Float64Array): Float64Array<ArrayBuffer> {
  const next = new Float64Array(buffer.length * 2);
  next.set(buffer);
  return next;
}

class Edges {
  data = new Float64Array(32 * STRIDE);
  length = 0;
  first: number;
  last = 0;

  constructor(private readonly height: number) {
    this.first = height;
  }

  line(x0: number, y0: number, x1: number, y1: number): void {
    if (y0 === y1) return;
    const wind = y0 < y1 ? 1 : -1;
    if (wind < 0) {
      const x = x0;
      const y = y0;
      x0 = x1;
      y0 = y1;
      x1 = x;
      y1 = y;
    }
    if (y1 <= 0 || y0 >= this.height) return;
    const slope = (x1 - x0) / (y1 - y0);
    const start = Math.max(0, y0);
    const end = Math.min(y1, this.height);
    this.first = Math.min(this.first, Math.floor(start));
    this.last = Math.max(this.last, Math.ceil(end));
    if (this.length === this.data.length) this.data = grow(this.data);
    const i = this.length;
    const data = this.data;
    data[i + Y0] = start;
    data[i + Y1] = end;
    data[i + X0] = start === y0 ? x0 : x0 + (start - y0) * slope;
    data[i + SLOPE] = slope;
    data[i + WIND] = wind;
    this.length += STRIDE;
  }

  cubic(
    x0: number, y0: number, x1: number, y1: number,
    x2: number, y2: number, x3: number, y3: number, depth = 0,
  ): void {
    if (Math.max(y0, y1, y2, y3) <= 0 || Math.min(y0, y1, y2, y3) >= this.height) return;
    const dx = x3 - x0;
    const dy = y3 - y0;
    const chordSquared = dx * dx + dy * dy;
    if (depth === 16 || (
      nearChord(x1 - x0, y1 - y0, dx, dy, chordSquared) &&
      nearChord(x2 - x0, y2 - y0, dx, dy, chordSquared)
    )) {
      this.line(x0, y0, x3, y3);
      return;
    }
    const ax = (x0 + x1) * 0.5;
    const ay = (y0 + y1) * 0.5;
    const bx = (x1 + x2) * 0.5;
    const by = (y1 + y2) * 0.5;
    const cx = (x2 + x3) * 0.5;
    const cy = (y2 + y3) * 0.5;
    const abx = (ax + bx) * 0.5;
    const aby = (ay + by) * 0.5;
    const bcx = (bx + cx) * 0.5;
    const bcy = (by + cy) * 0.5;
    const mx = (abx + bcx) * 0.5;
    const my = (aby + bcy) * 0.5;
    this.cubic(x0, y0, ax, ay, abx, aby, mx, my, depth + 1);
    this.cubic(mx, my, bcx, bcy, cx, cy, x3, y3, depth + 1);
  }
}

function nearChord(x: number, y: number, dx: number, dy: number, chordSquared: number): boolean {
  // Distance to the line alone misses collinear curves that turn back past an endpoint.
  const t = chordSquared === 0 ? 0 : Math.max(0, Math.min(1, (x * dx + y * dy) / chordSquared));
  const ex = x - dx * t;
  const ey = y - dy * t;
  return ex * ex + ey * ey <= FLATNESS_SQUARED;
}

function flatten(
  commands: ArrayLike<number>, edges: Edges, toX: (x: number) => number, toY: (y: number) => number,
): void {
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  for (let i = 0; i < commands.length;) {
    switch (commands[i++]) {
      case VectorOp.Move:
        edges.line(x, y, startX, startY);
        x = startX = toX(commands[i++]);
        y = startY = toY(commands[i++]);
        break;
      case VectorOp.Line: {
        const nextX = toX(commands[i++]);
        const nextY = toY(commands[i++]);
        edges.line(x, y, nextX, nextY);
        x = nextX;
        y = nextY;
        break;
      }
      case VectorOp.Quad: {
        const cx = toX(commands[i++]);
        const cy = toY(commands[i++]);
        const nextX = toX(commands[i++]);
        const nextY = toY(commands[i++]);
        edges.cubic(
          x, y,
          x + (cx - x) * (2 / 3), y + (cy - y) * (2 / 3),
          nextX + (cx - nextX) * (2 / 3), nextY + (cy - nextY) * (2 / 3),
          nextX, nextY,
        );
        x = nextX;
        y = nextY;
        break;
      }
      case VectorOp.Cubic: {
        const ax = toX(commands[i++]);
        const ay = toY(commands[i++]);
        const bx = toX(commands[i++]);
        const by = toY(commands[i++]);
        const nextX = toX(commands[i++]);
        const nextY = toY(commands[i++]);
        edges.cubic(x, y, ax, ay, bx, by, nextX, nextY);
        x = nextX;
        y = nextY;
        break;
      }
      case VectorOp.Close:
        edges.line(x, y, startX, startY);
        x = startX;
        y = startY;
        break;
    }
  }
  edges.line(x, y, startX, startY);
}

function edgeX(data: Float64Array, edge: number, y: number): number {
  return data[edge + X0] + (y - data[edge + Y0]) * data[edge + SLOPE];
}

// Mean of clamp(x, 0, 1) along a linear edge, split where it hits a pixel side.
function pixelIntegral(x0: number, x1: number): number {
  const lo = Math.min(x0, x1);
  const hi = Math.max(x0, x1);
  if (hi <= 0) return 0;
  if (lo >= 1) return 1;
  if (lo >= 0 && hi <= 1) return (lo + hi) * 0.5;
  if (hi <= 1) return 0.5 * hi * (hi / (hi - lo));
  if (lo <= 0) return (hi - 0.5) / (hi - lo);
  return 1 - 0.5 * (1 - lo) * ((1 - lo) / (hi - lo));
}

function addSpan(
  data: Float64Array, left: number, right: number, top: number, bottom: number, coverage: Float64Array,
): void {
  const l0 = edgeX(data, left, top);
  const l1 = edgeX(data, left, bottom);
  const r0 = edgeX(data, right, top);
  const r1 = edgeX(data, right, bottom);
  const start = Math.max(0, Math.floor(Math.min(l0, l1)));
  const end = Math.min(coverage.length, Math.ceil(Math.max(r0, r1)));
  const fullStart = Math.ceil(Math.max(l0, l1));
  const fullEnd = Math.floor(Math.min(r0, r1));
  for (let x = start; x < end; x++) {
    coverage[x] += (bottom - top) * (x >= fullStart && x < fullEnd
      ? 1
      : pixelIntegral(r0 - x, r1 - x) - pixelIntegral(l0 - x, l1 - x));
  }
}

function addBand(
  data: Float64Array, edges: Int32Array, count: number, ordered: Int32Array, positions: Float64Array,
  top: number, bottom: number, evenodd: boolean, coverage: Float64Array,
): void {
  let length = 0;
  const mid = (top + bottom) * 0.5;
  for (let i = 0; i < count; i++) {
    const edge = edges[i];
    if (data[edge + Y0] >= bottom || data[edge + Y1] <= top) continue;
    const x = edgeX(data, edge, mid);
    let j = length++;
    while (j > 0 && positions[j - 1] > x) {
      positions[j] = positions[j - 1];
      ordered[j] = ordered[j - 1];
      j--;
    }
    positions[j] = x;
    ordered[j] = edge;
  }

  let winding = 0;
  let left = -1;
  for (let i = 0; i < length; i++) {
    const edge = ordered[i];
    winding += data[edge + WIND];
    if ((evenodd ? winding & 1 : winding) !== 0) {
      if (left < 0) left = edge;
    } else if (left >= 0) {
      addSpan(data, left, edge, top, bottom, coverage);
      left = -1;
    }
  }
}

// Typed array sort is not available on the oldest TV browsers.
function sortEvents(values: Float64Array, first: number, last: number): void {
  while (last - first > 12) {
    const pivot = values[(first + last) >>> 1];
    let lo = first;
    let hi = last;
    while (lo <= hi) {
      while (values[lo] < pivot) lo++;
      while (values[hi] > pivot) hi--;
      if (lo <= hi) {
        const value = values[lo];
        values[lo++] = values[hi];
        values[hi--] = value;
      }
    }
    if (hi - first < last - lo) {
      sortEvents(values, first, hi);
      first = lo;
    } else {
      sortEvents(values, lo, last);
      last = hi;
    }
  }
  for (let i = first + 1; i <= last; i++) {
    const value = values[i];
    let j = i;
    while (j > first && values[j - 1] > value) {
      values[j] = values[j - 1];
      j--;
    }
    values[j] = value;
  }
}

class RowEvents {
  values = new Float64Array(32);
  length = 0;

  add(y: number): void {
    if (this.length === this.values.length) this.values = grow(this.values);
    this.values[this.length++] = y;
  }

  collect(data: Float64Array, active: Int32Array, count: number, top: number): void {
    this.length = 0;
    const bottom = top + 1;
    for (let i = 0; i < count; i++) {
      const a = active[i];
      const y0 = data[a + Y0];
      const y1 = data[a + Y1];
      if (y0 > top) this.add(y0);
      if (y1 < bottom) this.add(y1);
      for (let j = 0; j < i; j++) {
        const b = active[j];
        if (data[a + SLOPE] === data[b + SLOPE]) continue;
        const lo = Math.max(top, y0, data[b + Y0]);
        const hi = Math.min(bottom, y1, data[b + Y1]);
        if (lo >= hi) continue;
        const d0 = edgeX(data, a, lo) - edgeX(data, b, lo);
        const d1 = edgeX(data, a, hi) - edgeX(data, b, hi);
        if ((d0 < 0 && d1 > 0) || (d0 > 0 && d1 < 0)) {
          const cross = lo + (hi - lo) * (d0 / (d0 - d1));
          if (cross > lo && cross < hi) this.add(cross);
        }
      }
    }
    sortEvents(this.values, 0, this.length - 1);
  }
}

class PathSweep {
  readonly first: number;
  readonly last: number;
  readonly r: number;
  readonly g: number;
  readonly b: number;
  private readonly heads: Int32Array;
  private readonly next: Int32Array;
  private readonly active: Int32Array;
  private count = 0;

  constructor(private readonly edges: Edges, readonly path: VectorPath) {
    const first = this.first = edges.first;
    this.last = edges.last;
    const heads = this.heads = new Int32Array(this.last - first);
    const next = this.next = new Int32Array(edges.length / STRIDE);
    this.active = new Int32Array(next.length);
    const data = edges.data;
    for (let i = 0, edge = 0; edge < edges.length; i++, edge += STRIDE) {
      const bucket = Math.floor(data[edge + Y0]) - first;
      next[i] = heads[bucket];
      heads[bucket] = i + 1;
    }
    const fill = path.fill ?? 0xffffff;
    this.r = (fill >>> 16) & 255;
    this.g = (fill >>> 8) & 255;
    this.b = fill & 255;
  }

  scan(row: number, coverage: Float64Array, ordered: Int32Array, positions: Float64Array, events: RowEvents): boolean {
    if (row < this.first || row >= this.last) return false;
    const { active, heads, next } = this;
    const data = this.edges.data;
    let count = 0;
    for (let i = 0; i < this.count; i++) {
      if (data[active[i] + Y1] > row) active[count++] = active[i];
    }
    for (let i = heads[row - this.first]; i !== 0; i = next[i - 1]) active[count++] = (i - 1) * STRIDE;
    this.count = count;
    if (count === 0) return false;

    // The inside intervals only stay linear until an edge starts, ends or crosses another.
    events.collect(data, active, count, row);
    const evenodd = this.path.rule === "evenodd";
    let top = row;
    for (let i = 0; i <= events.length; i++) {
      const bottom = i === events.length ? row + 1 : events.values[i];
      if (top < bottom) addBand(data, active, count, ordered, positions, top, bottom, evenodd, coverage);
      top = bottom;
    }
    return true;
  }
}

/** Rasterize into premultiplied RGBA at a whole device-pixel size. */
export function rasterizeVector(vector: PathVectorData, width: number, height: number): Uint8Array {
  const pixels = new Uint8Array(width * height * 4);
  if (width === 0 || height === 0 || vector.paths.length === 0) return pixels;
  const [minX, minY, viewWidth, viewHeight] = vector.viewBox;
  // The scene fits the quad before world scaling; fitting again here would letterbox nonuniform scales.
  const toX = (x: number): number => (x - minX) / viewWidth * width;
  const toY = (y: number): number => (y - minY) / viewHeight * height;

  const sweeps: PathSweep[] = [];
  let maxEdges = 0;
  let first = height;
  let last = 0;
  for (let i = 0; i < vector.paths.length; i++) {
    const path = vector.paths[i];
    if (path.opacity <= 0) continue;
    const edges = new Edges(height);
    flatten(path.commands, edges, toX, toY);
    if (edges.length === 0) continue;
    const sweep = new PathSweep(edges, path);
    sweeps.push(sweep);
    maxEdges = Math.max(maxEdges, edges.length / STRIDE);
    first = Math.min(first, sweep.first);
    last = Math.max(last, sweep.last);
  }
  if (sweeps.length === 0) return pixels;

  const coverage = new Float64Array(width);
  const ordered = new Int32Array(maxEdges);
  const positions = new Float64Array(maxEdges);
  const events = new RowEvents();
  // Round after compositing, without keeping a second full-size bitmap on TVs.
  const composite = sweeps.length > 1 ? new Float64Array(width * 4) : null;
  for (let row = first; row < last; row++) {
    const offset = row * width * 4;
    for (let i = 0; i < sweeps.length; i++) {
      const sweep = sweeps[i];
      if (!sweep.scan(row, coverage, ordered, positions, events)) continue;
      const { r, g, b } = sweep;
      const opacity = sweep.path.opacity;
      for (let x = 0, p = 0; x < width; x++, p += 4) {
        const area = coverage[x];
        coverage[x] = 0;
        if (area <= 0) continue;
        const alpha = Math.min(1, area) * opacity;
        if (composite === null) {
          pixels[offset + p] = Math.round(r * alpha);
          pixels[offset + p + 1] = Math.round(g * alpha);
          pixels[offset + p + 2] = Math.round(b * alpha);
          pixels[offset + p + 3] = Math.round(255 * alpha);
        } else {
          const rest = 1 - alpha;
          composite[p] = r * alpha + composite[p] * rest;
          composite[p + 1] = g * alpha + composite[p + 1] * rest;
          composite[p + 2] = b * alpha + composite[p + 2] * rest;
          composite[p + 3] = 255 * alpha + composite[p + 3] * rest;
        }
      }
    }
    if (composite !== null) {
      for (let p = 0; p < composite.length; p++) {
        pixels[offset + p] = Math.round(composite[p]);
        composite[p] = 0;
      }
    }
  }
  return pixels;
}
