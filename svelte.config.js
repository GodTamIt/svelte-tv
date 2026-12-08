// SPDX-License-Identifier: Apache-2.0

import { scenePreprocess } from "./src/vite.js";

export default {
  preprocess: [scenePreprocess()],
  compilerOptions: {
    runes: true,
    experimental: { customRenderer: "svelte-tv-native/renderer" },
  },
};
