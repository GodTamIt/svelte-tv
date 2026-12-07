// SPDX-License-Identifier: Apache-2.0

import { startGallery } from "../examples/gallery/src/main.js";
import { APP_ROOT_URL } from "../hosts/nativescript/app/hostShims.js";
import type { NativeSceneOptions } from "../hosts/nativescript/app/startup.js";
import { WebPlatform } from "../src/engine/platform.js";
import type { RendererMainSettings } from "../src/engine/index.js";

export { getRenderer } from "../src/core/lightningInit.js";

// Adapted for Svelte TV; see hosts/nativescript/app/NativeScript-NOTICE.txt.
class NativeCanvasPlatform extends WebPlatform {
  override createCanvas(): HTMLCanvasElement {
    throw new Error("The native gallery needs its Canvas view before it can start");
  }

  override resolveSettings(settings: Partial<RendererMainSettings>): Partial<RendererMainSettings> {
    return {
      ...settings,
      // The plugin advertises vertex array objects in WebGL1 but only implements them in WebGL2.
      forceWebGL2: true,
      // Workers lack the canvas polyfill; its file responses and bitmap options need no probes.
      numImageWorkers: 0,
      createImageBitmapSupport: "full",
      premultiplyAlphaHonored: true,
    };
  }

  override sizeCanvas(canvas: HTMLCanvasElement, width: number, height: number): void {
    // Numeric setters size the GL buffer. A style write also resizes the view and buffer.
    canvas.width = width;
    canvas.height = height;
  }
}

export function startNativeScene(options: NativeSceneOptions) {
  return startGallery({
    ...options,
    backend: "webgl",
    platform: NativeCanvasPlatform,
    assets: APP_ROOT_URL,
    target: "",
  });
}
