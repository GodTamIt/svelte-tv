// SPDX-License-Identifier: Apache-2.0
import type { VectorData } from '../../../vector.js';
import type { AnimationManager } from '../animation/AnimationManager.js';
import type { TextureOptions } from '../../common/types.js';
import { DIRTY_TEXTURE, NULL, ST_CONTAIN, ST_TEXT } from '../nodes/NodeFlags.js';
import {
  F_H, F_ROTATION, F_SCALE_X, F_SCALE_Y, F_STRIDE, F_TEX_H, F_TEX_W, F_W,
  F_WA, F_WB, F_WC, F_WD, F_WTX, F_WTY, I_PARENT, I_STATE, I_STRIDE,
} from '../nodes/NodeLayout.js';
import type { NodeStore } from '../nodes/NodeStore.js';
import type { Viewport } from '../scene/ScenePass.js';
import { resolveUvRect } from './uvRect.js';

const SETTLE_FRAMES = 3;
const SHRINK_RATIO = 1.4;

interface RasterSize {
  readonly vector: VectorData;
  readonly quad: Float64Array;
  changedAt: number;
  w: number;
  h: number;
}

const length = (x: number, y: number): number => Math.sqrt(x * x + y * y);

export class VectorSizing {
  private frame = 0;
  private readonly sizes = new Map<number, RasterSize>();
  private readonly settling = new Set<number>();
  private readonly bounds = new Map<number, Map<number, number>>();
  private readonly uv = new Float64Array(4);
  private scanned = false;
  /** Limit allocations even on headless stages, where there is no GL limit to query. */
  maxSide = 4096;

  constructor(
    private readonly nodes: NodeStore,
    private readonly view: Viewport,
    private readonly animations: AnimationManager,
  ) {}

  beginFrame(): void {
    this.frame++;
    this.scanned = false;
    this.bounds.clear();
    this.settling.forEach((id) => this.nodes.markDirty(id, DIRTY_TEXTURE));
    this.settling.clear();
  }

  get needsFrame(): boolean {
    return this.settling.size !== 0;
  }

  release(id: number): void {
    this.sizes.delete(id);
    this.settling.delete(id);
    this.nodes.vectorSnaps[id] = false;
  }

  get(id: number, vector: VectorData): RasterSize | undefined {
    const size = this.sizes.get(id);
    return size?.vector === vector && size.w > 0 && size.h > 0 ? size : undefined;
  }

  resolve(id: number, vector: VectorData): void {
    const s = this.nodes;
    const fo = id * F_STRIDE;
    const f = s.f64;
    const w = f[fo + F_W]!;
    const h = f[fo + F_H]!;
    const tx = f[fo + F_WTX]!;
    const ty = f[fo + F_WTY]!;
    const a = f[fo + F_WA]!;
    const b = f[fo + F_WB]!;
    const c = f[fo + F_WC]!;
    const d = f[fo + F_WD]!;
    const x1 = a * w;
    const y1 = c * w;
    const x2 = b * h;
    const y2 = d * h;
    let size = this.sizes.get(id);
    if (size?.vector !== vector) {
      size = { vector, w: 0, h: 0, quad: new Float64Array([tx, ty, x1, y1, x2, y2]), changedAt: -Infinity };
      this.sizes.set(id, size);
    } else {
      const q = size.quad;
      if (tx !== q[0] || ty !== q[1] || x1 !== q[2] || y1 !== q[3] || x2 !== q[4] || y2 !== q[5]) {
        q[0] = tx; q[1] = ty; q[2] = x1; q[3] = y1; q[4] = x2; q[5] = y2;
        size.changedAt = this.frame;
      }
    }
    // Snapping a moving opening mark to successive whole pixels makes slow
    // translation visibly step. Wait for the quad, not just its size, to settle.
    const still = this.frame - size.changedAt >= SETTLE_FRAMES;
    s.vectorSnaps[id] = still && b === 0 && c === 0;
    if (still === false) this.settling.add(id);

    if (this.scanned === false) {
      this.scanned = true;
      for (let i = 0; i < this.animations.active.length; i++) {
        this.animations.active[i]!.collectRasterBounds(this.bounds);
      }
    }
    let width = length(x1, y1);
    let height = length(x2, y2);
    let tweening = false;
    if (this.bounds.size !== 0) {
      for (let n = id; n !== NULL; n = s.i32[n * I_STRIDE + I_PARENT]!) {
        const target = this.bounds.get(n);
        if (target?.has(F_SCALE_X) || target?.has(F_SCALE_Y) || (n === id && target !== undefined)) {
          tweening = true;
          break;
        }
      }
    }
    const options = s.textureOptions[id] as TextureOptions | null;
    const vw = vector.viewBox[2], vh = vector.viewBox[3];
    const refit = (s.u32[id * I_STRIDE + I_STATE]! & (ST_CONTAIN | ST_TEXT)) === ST_CONTAIN &&
      (f[fo + F_TEX_W] !== vw || f[fo + F_TEX_H] !== vh);
    const own = this.bounds.get(id);
    const rasterW = own?.get(F_W) ?? w;
    const rasterH = own?.get(F_H) ?? h;
    if (tweening || refit) {
      // Use the target transform without changing the quad that is drawn
      // while an old image with a different aspect ratio is on screen.
      let pa = 1, pb = 0, pc = 0, pd = 1;
      for (let n = id; n !== NULL; n = s.i32[n * I_STRIDE + I_PARENT]!) {
        const o = n * F_STRIDE;
        const target = this.bounds.get(n);
        let sx = target?.get(F_SCALE_X) ?? f[o + F_SCALE_X]!;
        let sy = target?.get(F_SCALE_Y) ?? f[o + F_SCALE_Y]!;
        if ((s.u32[n * I_STRIDE + I_STATE]! & (ST_CONTAIN | ST_TEXT)) === ST_CONTAIN) {
          const tw = n === id ? vw : f[o + F_TEX_W]!;
          const th = n === id ? vh : f[o + F_TEX_H]!;
          const nw = target?.get(F_W) ?? f[o + F_W]!;
          const nh = target?.get(F_H) ?? f[o + F_H]!;
          if (tw > 0 && th > 0 && nw > 0 && nh > 0) {
            sx *= Math.min(1, tw * nh / (th * nw));
            sy *= Math.min(1, th * nw / (tw * nh));
          }
        }
        const angle = f[o + F_ROTATION]!;
        const cos = angle === 0 ? 1 : Math.cos(angle);
        const sin = angle === 0 ? 0 : Math.sin(angle);
        const la = cos * sx, lb = -sin * sy, lc = sin * sx, ld = cos * sy;
        const na = la * pa + lb * pc;
        const nb = la * pb + lb * pd;
        pc = lc * pa + ld * pc;
        pd = lc * pb + ld * pd;
        pa = na;
        pb = nb;
      }
      width = length(pa, pc) * Math.abs(rasterW);
      height = length(pb, pd) * Math.abs(rasterH);
    }

    if (options?.resizeMode?.type === 'cover' && rasterW > 0 && rasterH > 0) {
      const uv = this.uv;
      resolveUvRect(uv, 0, 0, 1, 1, null, vw, vh, options, rasterW, rasterH, vw, vh);
      // The selected region, not the whole raster, must cover the device quad.
      width /= Math.abs(uv[2]! - uv[0]!);
      height /= Math.abs(uv[3]! - uv[1]!);
    }
    width *= this.view.pixelRatio;
    height *= this.view.pixelRatio;
    if (!(width > 0 && height > 0) || !isFinite(width + height)) return;
    const fit = Math.min(1, this.maxSide / Math.max(width, height));
    width = Math.max(1, Math.round(width * fit));
    height = Math.max(1, Math.round(height * fit));
    const canShrink = still && !tweening;
    if (width > size.w || (canShrink && size.w > width * SHRINK_RATIO)) size.w = width;
    if (height > size.h || (canShrink && size.h > height * SHRINK_RATIO)) size.h = height;
  }
}
