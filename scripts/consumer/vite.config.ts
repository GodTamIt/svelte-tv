// SPDX-License-Identifier: Apache-2.0

import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { classicPage } from "svelte-tv-native/build";
import { svelteTV } from "svelte-tv-native/vite";

export default defineConfig(({ mode }) => ({
  plugins: [
    ...svelteTV(),
    mode === "classic" && classicPage({
      index: fileURLToPath(new URL("./index.html", import.meta.url)),
      entry: "./src/main.ts",
      fileName: "app.js",
    }),
  ],
  logLevel: "warn",
}));
