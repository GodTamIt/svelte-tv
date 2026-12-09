// SPDX-License-Identifier: Apache-2.0
//
// Linear gradients baked into textures. The gradient shader works out every
// pixel's colour on every frame, which a TV GPU pays for heavily: dithered, it
// cost about 9 ms for each screen it covered against 2 for a texture (TCL Google
// TV, MediaTek MT5879). A gradient along an axis is the same all the way across
// the other, so it is baked once into a strip one dither tile deep and drawn as a
// row of tiles of that strip.

import { renderer } from "../core/lightningInit.js";

/** The dither's period in device pixels: a strip is this deep. */
export const TILE = 64;

export interface LinearGradientValue {
  /** 0xRRGGBBAA colours. */
  colors: number[];
  /** Radians, as `linearGradient` takes them: 0 runs down. */
  angle?: number;
  /** One per colour in [0, 1]; spread evenly when they don't match. */
  stops?: number[];
}

/** Which way a strip runs. */
export type GradientAxis = "down" | "up" | "right" | "left";

const EPSILON = 1e-6;
const near = (a: number, b: number) => Math.abs(a - b) < EPSILON;

/** The axis of `angle`, or null for one a strip can't draw. */
export function gradientAxis(angle: number): GradientAxis | null {
  // The shader turns `angle` by a quarter turn: 0 runs down, π up, -π/2 right.
  const turn = ((angle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  if (near(turn, 0) || near(turn, 2 * Math.PI)) return "down";
  if (near(turn, Math.PI)) return "up";
  if (near(turn, 1.5 * Math.PI)) return "right";
  if (near(turn, 0.5 * Math.PI)) return "left";
  return null;
}

const stopsOf = (gradient: LinearGradientValue): number[] => {
  const n = gradient.colors.length;
  if (gradient.stops && gradient.stops.length === n) return gradient.stops;
  const stops: number[] = [];
  for (let i = 0; i < n; i++) stops.push(n > 1 ? i / (n - 1) : 0);
  return stops;
};

/**
 * Interleaved gradient noise over the tile, in [0, 1): the pattern a dithered
 * gradient shader would draw at the same pixel.
 */
function noiseTile(): Float64Array {
  const tile = new Float64Array(TILE * TILE);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const v = 52.9829189 * ((0.06711056 * (x + 0.5) + 0.00583715 * (y + 0.5)) % 1);
      tile[y * TILE + x] = v - Math.floor(v);
    }
  }
  return tile;
}

/**
 * A strip `TILE` across and `length` device pixels along `axis`, from `from` of
 * the `total` the gradient spans (all of it by default), as RGBA bytes
 * premultiplied as the default shader blends them. A view with no colour or image
 * of its own under `linearGradient` writes the gradient's straight colour times
 * its alpha, `(rgb·a, a·a)`; the strip holds exactly that, so it draws the same.
 * `dither` spreads each value's rounding to 8 bits over the tile, which keeps a
 * slow, dark gradient from showing steps.
 */
export function bakeGradientStrip(gradient: LinearGradientValue, axis: GradientAxis, total: number, dither = true, from = 0, length = total - from) {
  const horizontal = axis === "right" || axis === "left";
  const width = horizontal ? length : TILE;
  const height = horizontal ? TILE : length;
  const bytes = new Uint8ClampedArray(width * height * 4);
  const colors = gradient.colors;
  const stops = stopsOf(gradient);
  const noise = dither ? noiseTile() : null;
  const channel = (value: number, c: number) => ((value >>> (24 - 8 * c)) & 0xff) / 255;
  // Each value along the strip once; the tile only adds the noise.
  const levels = new Float64Array(length * 4);
  for (let along = 0; along < length; along++) {
    const centre = (from + along + 0.5) / total;
    const dist = axis === "up" || axis === "left" ? 1 - centre : centre;
    let r = channel(colors[0]!, 0), g = channel(colors[0]!, 1), b = channel(colors[0]!, 2), a = channel(colors[0]!, 3);
    // The shader's stops: a smoothstep across each segment.
    for (let i = 1; i < colors.length; i++) {
      const span = stops[i]! - stops[i - 1]!;
      let t = span > 0 ? (dist - stops[i - 1]!) / span : dist >= stops[i]! ? 1 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const s = t * t * (3 - 2 * t);
      const next = colors[i]!;
      r += (channel(next, 0) - r) * s;
      g += (channel(next, 1) - g) * s;
      b += (channel(next, 2) - b) * s;
      a += (channel(next, 3) - a) * s;
    }
    const o = along * 4;
    levels[o] = r * a * 255;
    levels[o + 1] = g * a * 255;
    levels[o + 2] = b * a * 255;
    levels[o + 3] = a * a * 255;
  }
  let i = 0;
  for (let y = 0; y < height; y++) {
    const row = (y % TILE) * TILE;
    for (let x = 0; x < width; x++) {
      const o = (horizontal ? x : y) * 4;
      const alpha = levels[o + 3]!;
      // A pixel the gradient leaves clear stays clear.
      const n = noise !== null && alpha > 0 ? noise[row + (x % TILE)]! : 0.5;
      // Truncated: a clamped array's own rounding would bias every byte up by half
      // a level on top of the noise.
      bytes[i] = (levels[o]! + n) | 0;
      bytes[i + 1] = (levels[o + 1]! + n) | 0;
      bytes[i + 2] = (levels[o + 2]! + n) | 0;
      bytes[i + 3] = (alpha + n) | 0;
      i += 4;
    }
  }
  return { width, height, bytes };
}

function createStripTexture(src: () => ImageData | null, key: string) {
  if (!renderer || !("createTexture" in renderer) || !("stage" in renderer)) return null;
  return renderer.createTexture("ImageTexture", { src, premultiplyAlpha: false, key });
}

export interface GradientStrip {
  /** Null for a gradient clear throughout: nothing to draw. */
  texture: NonNullable<ReturnType<typeof createStripTexture>> | null;
  /** The tiles' boxes in the view's own units. */
  tiles: { x: number; y: number; width: number; height: number }[];
}

const strips = new Map<string, GradientStrip>();
/** Distinct strips kept: a gradient that changes colour with content makes one each. */
const KEPT = 32;

/**
 * Where along the gradient, in [0, 1] from its start, it isn't clear: before the
 * stop that leaves the first clear colours and after the one that reaches the
 * last. Null if it's clear throughout.
 */
export function visibleSpan(gradient: LinearGradientValue): [number, number] | null {
  const colors = gradient.colors;
  const stops = stopsOf(gradient);
  const opaque = (i: number) => (colors[i]! & 0xff) !== 0;
  let first = 0;
  while (first < colors.length && !opaque(first)) first++;
  if (first === colors.length) return null;
  let last = colors.length - 1;
  while (!opaque(last)) last--;
  const start = first > 0 ? stops[first - 1]! : 0;
  const end = last < colors.length - 1 ? stops[last + 1]! : 1;
  return [Math.max(0, start), Math.min(1, end)];
}

/** Device pixels per scene unit, or 0 on a backend that draws no textures. */
function pixelRatio(): number {
  const settings = (renderer as { settings?: { deviceLogicalPixelRatio?: number; devicePhysicalPixelRatio?: number } } | undefined)?.settings;
  if (!settings?.deviceLogicalPixelRatio) return 0;
  return settings.deviceLogicalPixelRatio * (settings.devicePhysicalPixelRatio ?? 1);
}

/**
 * `gradient` across a `width` × `height` view as tiles of one baked strip, or
 * null where it can't be baked (an angle off the axes, the DOM backend, no 2D
 * canvas) for the gradient shader to draw it instead. Strips are shared by key.
 */
export function gradientStrip(gradient: LinearGradientValue, width: number, height: number, dither = true): GradientStrip | null {
  const axis = gradientAxis(gradient.angle ?? 0);
  const ratio = pixelRatio();
  if (!axis || !ratio || typeof document === "undefined" || width <= 0 || height <= 0) return null;
  const horizontal = axis === "right" || axis === "left";
  const total = Math.max(1, Math.round((horizontal ? width : height) * ratio));
  // Only the stretch that isn't clear: a clear texel costs a TV GPU as much to
  // draw as any other.
  const span = visibleSpan(gradient);
  if (!span) return { texture: null, tiles: [] };
  const reversed = axis === "up" || axis === "left";
  const lo = reversed ? 1 - span[1] : span[0];
  const hi = reversed ? 1 - span[0] : span[1];
  const from = Math.max(0, Math.floor(lo * total));
  const length = Math.max(1, Math.min(total, Math.ceil(hi * total)) - from);
  const key = `gradient-strip:${axis}|${total}|${from}|${length}|${dither ? 1 : 0}|${gradient.colors.join(",")}|${stopsOf(gradient).join(",")}`;
  const across = horizontal ? height : width;
  const tile = TILE / ratio;
  const start = from / ratio;
  const size = length / ratio;
  const known = strips.get(key);
  let texture = known?.texture;
  if (!texture) {
    let image: ImageData | null = null;
    texture = createStripTexture(() => {
      if (image) return image;
      const baked = bakeGradientStrip(gradient, axis, total, dither, from, length);
      const context = document.createElement("canvas").getContext("2d");
      if (!context) return null;
      image = context.createImageData(baked.width, baked.height);
      image.data.set(baked.bytes);
      return image;
    }, key) ?? undefined;
    if (!texture) return null;
  }
  const tiles: GradientStrip["tiles"] = [];
  for (let offset = 0; offset < across; offset += tile) {
    // The last tile squeezes the strip into what's left; only its noise narrows.
    const breadth = Math.min(tile, across - offset);
    tiles.push(horizontal
      ? { x: start, y: offset, width: size, height: breadth }
      : { x: offset, y: start, width: breadth, height: size });
  }
  const strip = { texture, tiles };
  strips.delete(key);
  strips.set(key, strip);
  if (strips.size > KEPT) strips.delete(strips.keys().next().value!);
  return strip;
}

/**
 * `gradient` with `color` (0xRRGGBBAA) folded in as tinting a strip would: its
 * channels times the colour's, and the colour's alpha left for the view's alpha.
 */
export function tintedGradient(gradient: LinearGradientValue, color: number): LinearGradientValue {
  const scale = (value: number, shift: number) =>
    Math.round((((value >>> shift) & 0xff) * ((color >>> shift) & 0xff)) / 255) << shift;
  return {
    ...gradient,
    colors: gradient.colors.map((value) => (scale(value, 24) | scale(value, 16) | scale(value, 8) | (value & 0xff)) >>> 0),
  };
}
