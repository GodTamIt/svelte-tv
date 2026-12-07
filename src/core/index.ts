// SPDX-License-Identifier: Apache-2.0
// Modified for Svelte TV.
// Ported from SolidTV; adds the focus accessors and input lifecycle.

export * from "./elementNode.js";
export { getRenderer, loadFonts, renderer, type SdfFontType } from "./lightningInit.js";
export * from "./nodeTypes.js";
export * from "./utils.js";
export * from "./dom-renderer/domRenderer.js";
export type * from "./dom-renderer/domRendererTypes.js";
export type * from "./intrinsicTypes.js";
export type * from "./focusKeyTypes.js";
export * from "./config.js";
export * from "./shaders.js";
export { activeElement, setActiveElement } from "./activeElement.js";
export {
  focusPath,
  useFocusManager,
  type KeyEventLike,
  type KeyEventTarget,
} from "./focusManager.js";
export type {
  FpsUpdatePayload,
  Platform,
  PlatformConstructor,
  RendererSettings,
  ShaderNode,
  ShaderType,
  WebGlShaderType,
} from "../engine/index.js";
