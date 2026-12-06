// SPDX-License-Identifier: BSD-2-Clause

import "@nativescript/canvas-polyfill";
import "@solidtv/nativescript/shims";
import { Application, Color, GridLayout, Label, Screen, SwipeDirection, type SwipeGestureEventData } from "@nativescript/core";
import { isTvOS } from "@nativescript/core/platform";
import { Canvas } from "@nativescript/canvas";
import { bindCanvas, bindLifecycle, bindRemote, KeyBridge, type KeyBridgeTarget, type PausableRenderer, type RemoteBinding } from "@solidtv/nativescript";

declare function require(id: "gallery-scene"): {
  getRenderer(): PausableRenderer | undefined;
  startGallery(options: { backend: "webgl"; assets: string; width: number; height: number }): Promise<unknown>;
};

function bindTouch(canvas: Canvas, keys: KeyBridge) {
  const arrows: Partial<Record<SwipeDirection, string>> = {
    [SwipeDirection.left]: "ArrowLeft",
    [SwipeDirection.right]: "ArrowRight",
    [SwipeDirection.up]: "ArrowUp",
    [SwipeDirection.down]: "ArrowDown",
  };
  canvas.on("swipe", (event) => {
    const key = arrows[(event as SwipeGestureEventData).direction];
    if (key) keys.tap(key);
  });
  canvas.on("tap", () => keys.tap("Enter"));
  canvas.on("longPress", () => keys.tap("Backspace"));
}

async function start(canvas: Canvas) {
  bindCanvas(canvas);
  // Requiring the scene here initializes Svelte after the shims and the native surface exist.
  const { getRenderer, startGallery } = require("gallery-scene");
  const keys = new KeyBridge({ target: document as unknown as KeyBridgeTarget });
  const lifecycle = bindLifecycle(getRenderer, keys, Application);
  let remote: RemoteBinding | undefined;
  try {
    if (isTvOS) remote = bindRemote(keys, Application.ios.window);
    else bindTouch(canvas, keys);
    const { widthDIPs, heightDIPs } = Screen.mainScreen;
    const { width, height } = canvas.getActualSize();
    await startGallery({
      backend: "webgl", assets: "file:///app/",
      width: width || Math.max(widthDIPs, heightDIPs),
      height: height || Math.min(widthDIPs, heightDIPs),
    });
  } catch (error) {
    remote?.unbind();
    lifecycle.unbind();
    throw error;
  }
}

Application.run({
  create() {
    const root = new GridLayout();
    root.backgroundColor = new Color("#07080b");
    const canvas = new Canvas();
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.iosOverflowSafeArea = true;
    canvas.once("ready", () => {
      void start(canvas).catch((error: unknown) => {
        console.error("Gallery startup failed", error);
        const message = new Label();
        message.text = "The gallery could not start.";
        message.color = new Color("white");
        message.horizontalAlignment = "center";
        message.verticalAlignment = "middle";
        root.addChild(message);
      });
    });
    root.addChild(canvas);
    return root;
  },
});
