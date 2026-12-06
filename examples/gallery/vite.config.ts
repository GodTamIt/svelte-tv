// SPDX-License-Identifier: BSD-2-Clause

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import legacy from "@vitejs/plugin-legacy";
import { defineConfig } from "vite";
import { hostAssets } from "../../build/host-assets.js";
import { classicPage, legacyES5 } from "../../src/build/index.js";
import { legacyProps } from "../../src/legacy/plugin.js";
import { svelteTV } from "../../src/vite.js";

const gallery = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const targets = ["browser", "dom", "tizen", "webos", "android", "firebolt", "native"] as const;
type Target = typeof targets[number];

export default defineConfig(({ mode }) => {
  const target = mode === "development" || mode === "production" ? "browser" : mode as Target;
  if (!targets.includes(target)) throw new Error(`Unknown gallery mode: ${mode}`);
  const native = target === "native";
  const classic = target !== "browser" && !native;

  return {
    root: gallery("./"),
    base: "./",
    define: {
      __GALLERY_TARGET__: JSON.stringify(target),
      __GALLERY_PACKAGED_FONT__: target === "tizen" || target === "webos" ? JSON.stringify({
        atlasUrl: `data:image/png;base64,${readFileSync(gallery("public/fonts/Inter-400.msdf.png")).toString("base64")}`,
        atlasDataUrl: `data:application/json;base64,${readFileSync(gallery("public/fonts/Inter-400.msdf.json")).toString("base64")}`,
      }) : "undefined",
      SOLIDTV_DOM_RENDERING: target === "dom",
      SOLIDTV_DISABLE_SHADERS: target === "dom",
    },
    plugins: [
      legacyProps(),
      svelteTV(),
      hostAssets(new URL("../../", import.meta.url), ["LICENSE", "NOTICE", "LICENSES/Apache-2.0.txt"], "notices"),
      // The renderer does not export its package.json.
      hostAssets(new URL("../../node_modules/@solidtv/renderer/", import.meta.url), ["LICENSE", "NOTICE"], "notices/@solidtv/renderer"),
      hostAssets(new URL(".", import.meta.resolve("svelte/package.json")), ["LICENSE.md"], "notices/svelte"),
      !native && hostAssets(new URL(".", import.meta.resolve("core-js/package.json")), ["LICENSE"], "notices/core-js"),
      target === "tizen" && hostAssets(new URL("../../hosts/tizen/", import.meta.url), ["config.xml", "icon.png"]),
      target === "webos" && hostAssets(new URL("../../hosts/webos/", import.meta.url), ["appinfo.json", "icon.png", "largeIcon.png"]),
      target === "firebolt" && hostAssets(new URL(".", import.meta.resolve("@firebolt-js/sdk/package.json")), ["LICENSE", "NOTICE"]),
      ...(classic ? [classicPage({ index: gallery("index.html"), entry: "./src/browser.ts", fileName: "gallery.js" })] : native ? [] : [
        legacy({
          targets: ["ie 11"],
          modernTargets: ["chrome>=64", "firefox>=67", "safari>=11.1", "edge>=79"],
          modernPolyfills: true,
          additionalLegacyPolyfills: ["core-js/stable"],
        }),
        legacyES5(),
      ]),
    ],
    server: { fs: { allow: [gallery("../../")] } },
    build: {
      outDir: gallery(`../../dist/${target}`),
      emptyOutDir: true,
      ...(native ? {
        target: "es2020",
        lib: {
          entry: gallery("../../build/gallery-native.ts"),
          formats: ["cjs"],
          fileName: () => "gallery.cjs",
        },
        rolldownOptions: {
          // bindCanvas and the scene must share the renderer's default platform registry.
          external: [/^@solidtv\/renderer(?:\/|$)/],
          output: { codeSplitting: false },
        },
      } as const : classic ? {} : { minify: "terser" }),
    },
  };
});
