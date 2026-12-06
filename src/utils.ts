// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.
// Adapted from SolidTV for Svelte components.

import { isInteger, type Styles } from "./core/index.js";

const WEBGL_CONTEXT_IDS = [
  "webgl2",
  "webgl",
  "experimental-webgl2",
  "experimental-webgl",
];
// WebGL support never changes during a page's lifetime, so each distinct id
// list is probed exactly once and the result is cached forever. This is
// load-bearing on embedded TV boxes: every probe call creates a real WebGL
// context, and those boxes cap live contexts very low. Probing repeatedly (the
// old behavior bypassed the cache for any non-default argument) creates a new
// context each time, blows the page's context budget, and evicts the oldest
// context — the live render context — which then fails every createTexture.
const supportedWebglVersions = new Map<string, string[]>();

/**
 * Converts a color string to a color number value.
 */
export function hexColor(color: string | number = ""): number {
  if (isInteger(color)) {
    return color;
  }

  if (typeof color === "string") {
    // The renderer takes 0xRRGGBBAA; an RGB form is opaque.
    let hex = color;
    if (hex.charCodeAt(0) === 35 /* '#' */) hex = hex.slice(1);
    else if (hex.charCodeAt(0) === 48 && (hex.charCodeAt(1) | 32) === 120 /* '0x' */) hex = hex.slice(2);
    if (hex.length === 3 || hex.length === 4) {
      let long = "";
      for (let i = 0; i < hex.length; i++) long += hex.charAt(i) + hex.charAt(i);
      hex = long;
    }
    if (hex.length === 6) hex += "ff";
    return parseInt(hex, 16);
  }

  return 0x00000000;
}

export function combineStyles<T extends Styles>(
  style1: T | undefined,
  style2: T | undefined,
): T {
  if (!style1) {
    return style2!;
  }

  if (!style2) {
    return style1;
  }

  return {
    ...style2,
    ...style1,
  };
}

export function combineStylesMemo<T extends Styles>(
  style1: T | undefined,
  style2: T | undefined,
): () => T {
  if (!style1) {
    return () => style2!;
  }

  if (!style2) {
    return () => style1;
  }

  const combined = combineStyles(style1, style2);
  return () => combined;
}

export const clamp = (value: number, min: number, max: number) =>
  min < max
    ? Math.min(Math.max(value, min), max)
    : Math.min(Math.max(value, max), min);

export function mod(n: number, m: number): number {
  if (m === 0) return 0;
  return ((n % m) + m) % m;
}

/**
 * Identifies which versions of WebGL are supported, based on the input list of WebGL context IDs.
 * @param webglContextIds List of WebGL context IDs to check. Some common values are "webgl", "webgl2", "experimental-webgl", "experimental-webgl2".
 * @returns List of WebGL context IDs that are supported by the client.
 */
export function getWebglSupportedVersions(
  webglContextIds: string[] = WEBGL_CONTEXT_IDS,
): string[] {
  // Cache per distinct id list. The previous version only cached the default
  // list, so any caller passing its own array re-probed (and re-created a
  // context) on every call — see the comment on `supportedWebglVersions`.
  const cacheKey = webglContextIds.join("|");
  const cached = supportedWebglVersions.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  if (typeof document === "undefined") return [];
  // A canvas locks to its first context type; a successful WebGL2 probe says
  // nothing about WebGL1 on the same canvas. Release each probe immediately.
  const supports = webglContextIds.filter((id) => {
    try {
      const context = document.createElement("canvas").getContext(id) as WebGLRenderingContext | null;
      if (!context || typeof context.getParameter !== "function") return false;
      if (!context.isContextLost()) context.getExtension("WEBGL_lose_context")?.loseContext();
      return true;
    } catch {
      return false;
    }
  });

  supportedWebglVersions.set(cacheKey, supports);

  return supports;
}

export const supportsWebGL = (webGLSupportedVersion: string[]): boolean =>
  ["webgl", "experimental-webgl", "webgl2"].some((ver) =>
    webGLSupportedVersion.includes(ver),
  );

export const supportsWebGL2 = (webGLSupportedVersion: string[]): boolean =>
  webGLSupportedVersion.includes("webgl2");

export const supportsOnlyWebGL2 = (webGLSupportedVersion: string[]): boolean =>
  webGLSupportedVersion.includes("webgl2") &&
  !webGLSupportedVersion.includes("webgl") &&
  !webGLSupportedVersion.includes("experimental-webgl");
