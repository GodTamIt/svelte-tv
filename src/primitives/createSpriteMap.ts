// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import type { TextureMap } from "@solidtv/renderer";
import { renderer } from "../core/lightningInit.js";

export interface SpriteDef {
  name: string | number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function createSpriteMap(src: string, subTextures: SpriteDef[]): Record<string, InstanceType<TextureMap["SubTexture"]>> {
  const texture = renderer.createTexture("ImageTexture", { src });
  const sprites: Record<string, InstanceType<TextureMap["SubTexture"]>> = Object.create(null);
  for (const { name, x, y, width, height } of subTextures) {
    sprites[name] = renderer.createTexture("SubTexture", { texture, x, y, w: width, h: height });
  }
  return sprites;
}
