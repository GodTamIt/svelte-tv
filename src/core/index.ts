// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.
// Ported from SolidTV; adds the focus accessors and input lifecycle.

export * from './elementNode.js';
export { getRenderer, loadFonts, renderer, startLightningRenderer, type SdfFontType } from './lightningInit.js';
export * from './nodeTypes.js';
export * from './utils.js';
export * from './dom-renderer/domRenderer.js';
export type * from './dom-renderer/domRendererTypes.js';
export type * from './intrinsicTypes.js';
export type * from './focusKeyTypes.js';
export * from './config.js';
export * from './shaders.js';
export { activeElement, setActiveElement } from './activeElement.js';
export {
  focusPath,
  useFocusManager,
  type KeyEventLike,
  type KeyEventTarget,
} from './focusManager.js';
export type * from '@solidtv/renderer';
export { type AnimationSettings } from './intrinsicTypes.js';
// Solid's own versions of names the renderer also exports
export { TextNode } from './nodeTypes.js';
export type { FontLoadOptions, TextProps } from './intrinsicTypes.js';
export type { IEventEmitter } from './dom-renderer/domRendererTypes.js';
// hopefully fix up webpack error
import { assertTruthy, deg2Rad } from '@solidtv/renderer/utils';
export { assertTruthy, deg2Rad };
