// SPDX-License-Identifier: BSD-2-Clause

import { scenePreprocess } from "./src/vite.js";

export default {
  preprocess: [scenePreprocess()],
  compilerOptions: {
    runes: true,
    experimental: { customRenderer: "svelte-tv/renderer" },
  },
};
