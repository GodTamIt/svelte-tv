// SPDX-License-Identifier: Apache-2.0

export enum VectorOp {
  Move = 0,
  Line = 1,
  Quad = 2,
  Cubic = 3,
  Close = 4,
}

export interface VectorPath {
  /** Absolute opcodes followed by their coordinates (control points first). */
  readonly commands: ArrayLike<number>;
  readonly rule: "nonzero" | "evenodd";
  readonly opacity: number;
  /** RGB in 0xRRGGBB, or null to use the view's tint. */
  readonly fill: number | null;
}

type ViewBox = readonly [number, number, number, number];

export interface PathVectorData {
  readonly viewBox: ViewBox;
  readonly paths: readonly VectorPath[];
}

/** A static SVG normalized by the Vite plugin, with its offline rasterizer. */
export interface SvgVectorData {
  readonly viewBox: ViewBox;
  readonly svg: string;
  readonly rasterize: (svg: string, naturalWidth: number, naturalHeight: number, width: number, height: number) => Uint8Array;
}

export type VectorData = PathVectorData | SvgVectorData;

/** Define an immutable image source. Reuse its identity to share rasterized textures. */
export function defineVector(vector: PathVectorData): PathVectorData {
  return vector;
}
