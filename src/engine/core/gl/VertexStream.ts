// SPDX-License-Identifier: Apache-2.0
// Modified for Svelte TV.
/**
 * A vertex is six words: x, y, u, v, premultiplied colour and `a_extra`.
 * Keep ScenePass.emit, TextEmitter.emitText and GlBackend.point in sync
 * when changing this layout. UVs stay floats: a UPC Horizon box drew
 * each image as a single colour with normalized UNSIGNED_SHORT.
 */
export const WORDS_PER_VERTEX = 6;
export const WORDS_PER_QUAD = 24;
export const BYTES_PER_VERTEX = 24;
// One quad short of the Uint16 index ceiling (spec 7.2): a WebGL2 context
// always treats index 65535 as primitive-restart for UNSIGNED_SHORT
// (WebGL 2.0 spec 5.18), even when restart is not requested, so quad
// 16383's last vertex (index 65535 at the full 16384) would silently drop
// its second triangle under forceWebGL2.
export const MAX_QUADS = 16383;

/**
 * The frame's vertex data: one ArrayBuffer with Float32 and Uint32 views,
 * rebuilt every drawn frame and uploaded with one bufferData. Vertex layout is
 * documented in roadmap section 4.4.
 */
export class VertexStream {
  readonly buffer: ArrayBuffer;
  readonly f32: Float32Array;
  readonly u32: Uint32Array;
  readonly capacityQuads: number;
  /** Next free word; only ever advances by WORDS_PER_QUAD, so quadCount is always an integer. */
  cursor = 0;

  /**
   * `capacityQuads` must be an integer in [1, MAX_QUADS]. Not clamped here
   * (no input validation, per CLAUDE.md): the owner is responsible for
   * staying within range (phase 1c will).
   */
  constructor(capacityQuads: number) {
    this.capacityQuads = capacityQuads;
    this.buffer = new ArrayBuffer(capacityQuads * WORDS_PER_QUAD * 4);
    this.f32 = new Float32Array(this.buffer);
    this.u32 = new Uint32Array(this.buffer);
  }

  get quadCount(): number {
    return this.cursor / WORDS_PER_QUAD;
  }

  get isFull(): boolean {
    return this.cursor >= this.f32.length;
  }

  reset(): void {
    this.cursor = 0;
  }
}
