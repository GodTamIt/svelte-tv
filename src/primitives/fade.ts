// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import type { ElementNode } from "../core/elementNode.js";

export const ALPHA_NONE = { alpha: 0 };
export const ALPHA_FULL = { alpha: 1 };

export function fadeIn(node: ElementNode): void {
  if (!node.lng.animate) return;
  node.alpha = 0;
  node.animate(ALPHA_FULL).start();
}

export function fadeOut(node: ElementNode): Promise<void> {
  if (!node.lng.animate) return Promise.resolve();
  return node.animate(ALPHA_NONE).start().waitUntilStopped();
}
