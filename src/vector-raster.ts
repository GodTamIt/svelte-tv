// SPDX-License-Identifier: Apache-2.0
import { createRasterizer } from "./vendor/vector-raster/binding.js";

let rasterizer: ReturnType<typeof createRasterizer> | undefined;

/** Render a canonical, self-contained SVG into premultiplied RGBA. */
export function rasterizeSvg(svg: string, naturalW: number, naturalH: number, w: number, h: number): Uint8Array {
  if (!Number.isFinite(naturalW) || !Number.isFinite(naturalH) || naturalW <= 0 || naturalH <= 0 ||
      !Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w <= 0 || h <= 0 || w * h > 0x1fffffff) {
    throw new RangeError("Invalid SVG viewport or raster size");
  }
  // Keep the inner viewport's alignment and clipping while scaling the drawn quad.
  const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${naturalW} ${naturalH}" preserveAspectRatio="none">${svg}</svg>`;
  try {
    return (rasterizer ??= createRasterizer())(source, w, h);
  } catch (error) {
    // A translated Rust trap can leave the heap and stack in an unusable state.
    rasterizer = undefined;
    throw error;
  }
}
