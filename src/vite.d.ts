// SPDX-License-Identifier: Apache-2.0

import type { Plugin, PluginOption } from "vite";
import type { PreprocessorGroup } from "svelte/compiler";

export interface VectorAssetsOptions {
  /** Local font files for SVG text outlines, relative to Vite's root or absolute. System fonts are never used. */
  fontFiles?: readonly string[];
  /** Optional default family from fontFiles for SVG text. */
  defaultFontFamily?: string;
}

export interface SvelteTVOptions {
  /** The app's Svelte preprocessors, which run before the scene rewrite. They replace any in svelte.config.js. */
  preprocess?: PreprocessorGroup | PreprocessorGroup[];
  vector?: VectorAssetsOptions;
}

export function svelteTV(options?: SvelteTVOptions): PluginOption[];
/** Compiles local and package SVG imports ending in `?vector` to vector data. Included in `svelteTV()`. */
export function vectorAssets(options?: VectorAssetsOptions): Plugin;
/**
 * Preserves scene handler props and boolean shorthands and turns `transition:`,
 * `in:` and `out:` into scene transitions. `svelteTV()` includes it; add it last
 * to `preprocess` in a setup that calls `svelte()` directly.
 */
export function scenePreprocess(): PreprocessorGroup;
