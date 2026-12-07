// SPDX-License-Identifier: BSD-2-Clause

import { startGallery } from "./main.js";

declare const __GALLERY_TARGET__: "browser" | "dom" | "tizen" | "webos" | "android" | "firebolt";

type TizenWindow = Window & {
  tizen?: {
    application: { getCurrentApplication(): { exit(): void } };
    tvinputdevice?: {
      getSupportedKeys(): { name: string }[];
      registerKey(name: string): void;
    };
  };
};

function registerTizenMediaKeys() {
  const mediaKeys = [
    "MediaPlayPause", "MediaPlay", "MediaPause", "MediaStop", "MediaRewind",
    "MediaFastForward", "MediaTrackPrevious", "MediaTrackNext",
  ];
  try {
    const input = (window as TizenWindow).tizen?.tvinputdevice;
    if (!input || typeof input.registerKey !== "function") return;
    for (const { name } of input.getSupportedKeys()) {
      if (mediaKeys.indexOf(name) === -1) continue;
      try {
        input.registerKey(name);
      } catch {
        // A rejected key must not stop registration of the remaining keys.
      }
    }
  } catch {
    // A preview or restricted host can lack access to the input device API.
  }
}

const status = document.getElementById("boot-status");

// Both manifests leave Back to the app. Listen before startup, which can take
// seconds on an old TV or fail, so Back always leaves an app that didn't
// handle it. On window, so the focus manager's document listener runs first.
if (__GALLERY_TARGET__ === "tizen" || __GALLERY_TARGET__ === "webos") {
  window.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.repeat) return;
    if (__GALLERY_TARGET__ === "tizen" && event.keyCode === 10009) {
      (window as TizenWindow).tizen?.application.getCurrentApplication().exit();
    } else if (__GALLERY_TARGET__ === "webos" && event.keyCode === 461) {
      window.close();
    }
  });
}

if (__GALLERY_TARGET__ === "tizen") registerTizenMediaKeys();

startGallery({ backend: __GALLERY_TARGET__ === "dom" ? "dom" : "webgl" }).then(({ renderer }) => {
  status?.remove();
  // The WebGL backend never restores a lost context, so the scene would stay frozen after a GPU
  // reset or a WebView's GPU process exiting.
  if (__GALLERY_TARGET__ !== "dom") renderer.on("contextLost", () => location.reload());
  if (__GALLERY_TARGET__ === "firebolt" && "pause" in renderer && "resume" in renderer) {
    void import("../../../hosts/firebolt/lifecycle.js").then(({ readyFirebolt }) => readyFirebolt(renderer)).catch((error: unknown) => {
      console.warn("Firebolt startup failed", error);
    });
  }
}).catch((error: unknown) => {
  if (status) status.textContent = "The gallery could not start.";
  console.error("Gallery startup failed", error);
});
