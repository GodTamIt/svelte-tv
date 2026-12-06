// SPDX-License-Identifier: BSD-2-Clause

import { defineConfig } from "vitest/config";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { sceneHandlers } from "./src/vite.js";

export default defineConfig({
  // Native hosts run client effects without a browser. Compile the same way in Node tests.
  plugins: [sceneHandlers(), svelte({ dynamicCompileOptions: () => ({ generate: "client" }) })],
  resolve: { conditions: ["svelte-custom-renderer", "browser", "svelte", "development"] },
  ssr: {
    noExternal: ["svelte", "esm-env"],
    resolve: { conditions: ["svelte-custom-renderer", "module", "development"] },
  },
  test: {
    include: ["tests/**/*.{test,spec}.ts"],
    server: { deps: { inline: [/^svelte(?:\/|$)/] } },
  },
});
