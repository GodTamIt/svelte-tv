// SPDX-License-Identifier: BSD-2-Clause

import type { PluginOption } from "vite";
import type { PreprocessorGroup } from "svelte/compiler";

export interface SvelteTVOptions {
  /** The app's Svelte preprocessors, which run before the scene rewrite. They replace any in svelte.config.js. */
  preprocess?: PreprocessorGroup | PreprocessorGroup[];
}

export function svelteTV(options?: SvelteTVOptions): PluginOption[];
/**
 * Keeps handler props on scene tags from becoming Svelte listeners and turns
 * `transition:`, `in:` and `out:` into scene transitions. `svelteTV()`
 * includes it; add it last to `preprocess` in a setup that calls `svelte()`
 * directly.
 */
export function scenePreprocess(): PreprocessorGroup;
