// SPDX-License-Identifier: BSD-2-Clause

import { svelte } from "@sveltejs/vite-plugin-svelte";

/** Compile app components and their snippets against the same scene renderer. */
export function svelteTV() {
  return [
    {
      name: "svelte-tv:scene",
      config: () => ({
        resolve: { dedupe: ["svelte", "@solidtv/renderer", "svelte-tv"] },
        optimizeDeps: { exclude: ["svelte-tv"] },
      }),
    },
    ...svelte({
      compilerOptions: { hmr: false, experimental: { customRenderer: "svelte-tv/renderer" } },
    }),
  ];
}
