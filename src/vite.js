// SPDX-License-Identifier: Apache-2.0

import { svelte } from "@sveltejs/vite-plugin-svelte";
import { scenePreprocess } from "./build/sceneMarkup.js";
import { vectorAssets } from "./build/vectorAssets.js";

export { scenePreprocess, vectorAssets };

/**
 * Compile app components and their snippets against the same scene renderer.
 *
 * @param {import("./vite.js").SvelteTVOptions} [options]
 */
export function svelteTV({ preprocess = [], vector } = {}) {
  return [
    vectorAssets(vector),
    {
      name: "sveltetv:scene",
      config: () => ({
        resolve: { dedupe: ["svelte", "svelte-tv-native"] },
        optimizeDeps: { exclude: ["svelte-tv-native"] },
      }),
    },
    ...svelte({
      // This replaces any preprocess in svelte.config.js.
      preprocess: [...(Array.isArray(preprocess) ? preprocess : [preprocess]), scenePreprocess()],
      compilerOptions: { hmr: false, experimental: { customRenderer: "svelte-tv-native/renderer" } },
    }),
  ];
}
