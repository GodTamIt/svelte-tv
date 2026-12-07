// SPDX-License-Identifier: Apache-2.0

import { KeyBridge, type KeyBridgeTarget } from "./KeyBridge";
import { bindLifecycle, type LifecycleEvents, type PausableRenderer } from "./lifecycle";

interface Size {
  width: number;
  height: number;
}

interface NativeCanvas {
  width: number;
  height: number;
  getContext(type: string): unknown;
  getActualSize(): Size;
}

export interface NativeSceneOptions extends Size {
  canvas: HTMLCanvasElement;
}

interface NativeStartup {
  canvas: NativeCanvas;
  screen: { widthDIPs: number; heightDIPs: number };
  loadScene(): {
    getRenderer(): PausableRenderer | undefined;
    startNativeScene(options: NativeSceneOptions): Promise<unknown>;
  };
  application: LifecycleEvents;
  keyTarget: KeyBridgeTarget;
  bindInput(keys: KeyBridge): () => void;
}

export async function startNativeGallery({ canvas, screen, loadScene, application, keyTarget, bindInput }: NativeStartup) {
  const { getRenderer, startNativeScene } = loadScene();
  const keys = new KeyBridge(keyTarget);
  const stopLifecycle = bindLifecycle(getRenderer, keys, application);
  let stopInput: (() => void) | undefined;
  try {
    stopInput = bindInput(keys);
    const { width, height } = canvas.getActualSize();
    const { widthDIPs, heightDIPs } = screen;
    await startNativeScene({
      canvas: canvas as unknown as HTMLCanvasElement,
      width: width || Math.max(widthDIPs, heightDIPs),
      height: height || Math.min(widthDIPs, heightDIPs),
    });
  } catch (error) {
    try {
      stopInput?.();
    } finally {
      try { keys.releaseAll(); } finally { stopLifecycle(); }
    }
    throw error;
  }
}
