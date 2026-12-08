// SPDX-License-Identifier: Apache-2.0

import { Config, createRenderer, loadFonts, useFocusManager } from "svelte-tv-native";
import { PackagedWebPlatform } from "svelte-tv-native/packaged";
import type { PlatformConstructor } from "../../../src/engine/platform.js";
import App from "./App.svelte";

declare const __GALLERY_PACKAGED_FONT__: { atlasUrl: string; atlasDataUrl: string } | undefined;

interface GalleryOptions {
  target?: string | HTMLElement;
  backend?: "webgl" | "dom";
  assets?: string;
  width?: number;
  height?: number;
  canvas?: HTMLCanvasElement;
  platform?: PlatformConstructor;
}

export async function startGallery(options: GalleryOptions = {}) {
  const width = options.width ?? ((typeof innerWidth === "number" && innerWidth) || 1920);
  const height = options.height ?? ((typeof innerHeight === "number" && innerHeight) || 1080);
  const scale = Math.min(width / 1920, height / 1080);
  Config.domRendererEnabled = options.backend === "dom";
  Config.preventDefaultOnHandledKeys = true;
  Config.fontSettings.fontFamily = Config.domRendererEnabled ? "sans-serif" : "Inter";
  const scene = createRenderer({
    appWidth: 1920,
    appHeight: 1080,
    deviceLogicalPixelRatio: scale,
    devicePhysicalPixelRatio: typeof devicePixelRatio === "number" ? Math.min(devicePixelRatio, 2) : 1,
    clearColor: 0x07080bff,
    numImageWorkers: 0,
    canvas: options.canvas,
    platform: options.platform ?? (typeof __GALLERY_PACKAGED_FONT__ === "undefined" ? undefined : PackagedWebPlatform),
  }, options.target ?? "app");
  let stopKeys: (() => void) | undefined;
  try {
    // The defaults cover arrow, Enter and Back names and codes; add the older spellings.
    stopKeys = useFocusManager({
      Enter: "Select",
      Left: "Left",
      Right: "Right",
      Back: ["Escape", "Back"],
    });
    if (!Config.domRendererEnabled) {
      const base = options.assets ?? "./";
      // A packaged page has an opaque file origin: even its own atlas can't be read by XHR.
      const atlas = typeof __GALLERY_PACKAGED_FONT__ !== "undefined" ? __GALLERY_PACKAGED_FONT__ : {
        atlasUrl: `${base}fonts/Inter-400.msdf.png`,
        atlasDataUrl: `${base}fonts/Inter-400.msdf.json`,
      };
      await loadFonts([{
        type: "msdf", fontFamily: "Inter", ...atlas,
        metrics: { ascender: 2728, descender: -680, lineGap: 0, unitsPerEm: 2816 },
      }]);
    }
    scene.render(App);
  } catch (error) {
    try { stopKeys?.(); } finally { await scene.destroy(); }
    throw error;
  }
  const releaseKeys = stopKeys;
  return { renderer: scene.renderer, destroy() { releaseKeys(); return scene.destroy(); } };
}
