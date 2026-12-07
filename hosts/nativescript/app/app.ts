// SPDX-License-Identifier: Apache-2.0

import "@nativescript/canvas-polyfill";
import "./shims";
import { Application, Color, GridLayout, Label, Screen, SwipeDirection, type EventData, type SwipeGestureEventData } from "@nativescript/core";
import { isTvOS } from "@nativescript/core/platform";
import { Canvas } from "@nativescript/canvas";
import type { KeyBridge, KeyBridgeTarget } from "./KeyBridge";
import { bindRemote } from "./remote";
import { startNativeGallery } from "./startup";

declare function require(id: "gallery-scene"): ReturnType<Parameters<typeof startNativeGallery>[0]["loadScene"]>;

function bindTouch(canvas: Canvas, keys: KeyBridge) {
  const arrows: Partial<Record<SwipeDirection, string>> = {
    [SwipeDirection.left]: "ArrowLeft",
    [SwipeDirection.right]: "ArrowRight",
    [SwipeDirection.up]: "ArrowUp",
    [SwipeDirection.down]: "ArrowDown",
  };
  const swipe = (event: EventData) => {
    const key = arrows[(event as SwipeGestureEventData).direction];
    if (key) keys.tap(key);
  };
  const tap = () => keys.tap("Enter");
  const longPress = () => keys.tap("Backspace");
  const stop = () => {
    canvas.off("swipe", swipe);
    canvas.off("tap", tap);
    canvas.off("longPress", longPress);
  };
  try {
    canvas.on("swipe", swipe);
    canvas.on("tap", tap);
    canvas.on("longPress", longPress);
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}

function start(canvas: Canvas) {
  return startNativeGallery({
    canvas,
    screen: Screen.mainScreen,
    // The engine reads the file origin on import, after the polyfill and shims have run.
    loadScene: () => require("gallery-scene"),
    application: Application,
    keyTarget: document as unknown as KeyBridgeTarget,
    bindInput: (keys) => isTvOS ? bindRemote(keys, Application.ios.window) : bindTouch(canvas, keys),
  });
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
