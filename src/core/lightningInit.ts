// SPDX-License-Identifier: Apache-2.0
// Modified for Svelte TV.
// Ported from SolidTV; browser inspection starts with the renderer.

import {
  prefetchFont,
  RendererMain,
  type FontLoadOptions as SdfFontLoadOptions,
  type FontPrefetchOptions,
} from "../engine/index.js";
import { initClickInspector } from "./clickInspector.js";
import { Config, DOM_RENDERING, SHADERS_ENABLED } from "./config.js";
import { DOMRendererMain, loadFontToDom } from "./dom-renderer/domRenderer.js";
import { disposeParkedRoots } from "./elementNode.js";
import type { FontLoadOptions } from "./intrinsicTypes.js";
import { registerDefaultShaders } from "./shaders.js";

export type SdfFontType = "ssdf" | "msdf";
export let renderer: RendererMain | DOMRendererMain;

export const getRenderer = () => renderer;

function backendSettings(options: NonNullable<Config["rendererOptions"]>) {
  if (!("defaultShaders" in options)) {
    return options;
  }
  const { defaultShaders, ...settings } = options;
  return settings;
}

export function startRenderer(
  options: NonNullable<Config["rendererOptions"]>,
  rootId: string | HTMLElement = "app",
) {
  // Inlined (not isDomRendererActive()) so bundlers can fold DOM_RENDERING to
  // false and drop the DOMRendererMain branch + import in WebGL builds.
  const enableDomRenderer = DOM_RENDERING && Config.domRendererEnabled;
  const settings = backendSettings(options);

  if (enableDomRenderer) {
    renderer = new DOMRendererMain(settings, rootId);
  } else {
    const rendererMain = new RendererMain(settings, rootId);
    if (SHADERS_ENABLED && options.defaultShaders !== false) {
      registerDefaultShaders(rendererMain);
    }
    renderer = rendererMain;
  }

  initClickInspector();

  // A stage now exists, so any fonts requested before this point can finish.
  flushPendingFonts();

  return renderer;
}

/** @internal */
export function destroyRenderer(backend: typeof renderer) {
  try {
    try {
      disposeParkedRoots(backend);
    } finally {
      backend.destroy();
    }
  } finally {
    // Like before startup, the renderer binding is only valid inside an active scene.
    if (renderer === backend) renderer = undefined!;
  }
}

/**
 * A `loadFonts()` call made before the renderer existed. The download is
 * already in flight; only the stage-dependent half is still owed.
 */
interface PendingFontLoad {
  fonts: FontLoadOptions[];
  resolve: () => void;
  reject: (reason?: unknown) => void;
}

const pendingFontLoads: PendingFontLoad[] = [];

/**
 * Hand fonts to the stage. Requires a renderer.
 */
async function attachFonts(fonts: FontLoadOptions[]) {
  const enableDomRenderer = DOM_RENDERING && renderer instanceof DOMRendererMain;
  return Promise.all(
    fonts.map((font) => {
      if (
        !enableDomRenderer &&
        "type" in font &&
        (font.type === "msdf" || font.type === "ssdf")
      ) {
        return renderer.stage.loadFont("sdf", font as SdfFontLoadOptions);
      }
      if ("fontUrl" in font && enableDomRenderer) {
        loadFontToDom(font);
      }
    }),
  );
}

function flushPendingFonts() {
  if (pendingFontLoads.length === 0) {
    return;
  }

  const queued = pendingFontLoads.splice(0, pendingFontLoads.length);
  for (let i = 0; i < queued.length; i++) {
    const pending = queued[i]!;
    attachFonts(pending.fonts).then(() => pending.resolve(), pending.reject);
  }
}

/**
 * Load fonts into the renderer.
 *
 * Can be called either side of `createRenderer()`, including between scenes
 * once `scene.destroy()` resolves. Calling it *first* is preferred: downloads
 * overlap renderer boot (GL context, shaders, buffers), and the fonts attach
 * to the stage as soon as it exists.
 *
 * The returned promise resolves when the fonts are attached to the stage — so
 * when called before `createRenderer()`, it cannot settle until
 * `createRenderer()` has run. Do not `await` it before creating the renderer.
 */
export async function loadFonts(fonts: FontLoadOptions[]) {
  if (renderer !== undefined) {
    await attachFonts(fonts);
    return;
  }

  // Inlined so the loadFontToDom branch + import tree-shake in WebGL builds.
  const enableDomRenderer = DOM_RENDERING && Config.domRendererEnabled;
  const deferred: FontLoadOptions[] = [];

  for (let i = 0; i < fonts.length; i++) {
    const font = fonts[i]!;

    // The DOM path registers fonts with the document, never with a stage —
    // there is nothing to wait for, so finish it here.
    if (enableDomRenderer) {
      if ("fontUrl" in font) {
        loadFontToDom(font);
      }
      continue;
    }

    // Starts the download now; the stage-dependent half is owed until
    // `createRenderer()` runs and `flushPendingFonts()` attaches it.
    prefetchFont(font as FontPrefetchOptions);
    deferred.push(font);
  }

  if (deferred.length === 0) {
    return;
  }

  await new Promise<void>((resolve, reject) => {
    pendingFontLoads.push({ fonts: deferred, resolve, reject });
  });
}
