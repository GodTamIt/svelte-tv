// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import type { RendererMain } from "@solidtv/renderer";
import { writable } from "svelte/store";

const initial = { fps: 0, average: 0, min: 0, max: 0, quads: 0, draws: 0 };
export const fpsMetrics = writable(initial as typeof initial & { memory?: ReturnType<RendererMain["memoryInfo"]> });
let samples = 0;
let total = 0;

export function resetCounter() {
  samples = total = 0;
  fpsMetrics.set(initial);
}

export function setupFPS({ renderer }: { renderer: RendererMain }) {
  function frame(target: RendererMain, data: number | { fps: number }) {
    const fps = typeof data === "number" ? data : data.fps;
    if (fps <= 5) return;
    total += fps;
    samples++;
    fpsMetrics.update((previous) => ({
      ...previous, fps, average: Math.round(total / samples), min: Math.min(previous.min || fps, fps),
      max: Math.max(previous.max, fps), memory: samples % 10 === 1 ? target.memoryInfo() : previous.memory,
    }));
  }
  function render(_target: RendererMain, data: { quads: number; renderOps: number }) {
    fpsMetrics.update((previous) => ({ ...previous, quads: data.quads, draws: data.renderOps }));
  }
  renderer.on("fpsUpdate", frame);
  renderer.on("renderUpdate", render);
  return () => {
    renderer.off("fpsUpdate", frame);
    renderer.off("renderUpdate", render);
  };
}
