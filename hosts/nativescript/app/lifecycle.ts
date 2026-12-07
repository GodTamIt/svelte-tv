// SPDX-License-Identifier: Apache-2.0
// Adapted for Svelte TV; see NativeScript-NOTICE.txt.

import type { KeyBridge } from "./KeyBridge";

export interface PausableRenderer {
  pause(options: { immediate: boolean }): void;
  resume(): void;
}

export interface LifecycleEvents {
  on(event: "suspend" | "resume", handler: () => void): void;
  off(event: "suspend" | "resume", handler: () => void): void;
}

export function bindLifecycle(getRenderer: () => PausableRenderer | undefined, keys: KeyBridge, application: LifecycleEvents) {
  const suspend = () => {
    // UIKit may never send key-up, and Apple disallows GL calls in the background.
    try {
      keys.releaseAll();
    } finally {
      getRenderer()?.pause({ immediate: true });
    }
  };
  const resume = () => getRenderer()?.resume();
  application.on("suspend", suspend);
  try {
    application.on("resume", resume);
  } catch (error) {
    application.off("suspend", suspend);
    throw error;
  }
  return () => {
    application.off("suspend", suspend);
    application.off("resume", resume);
  };
}
