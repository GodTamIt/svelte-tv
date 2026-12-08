// SPDX-License-Identifier: Apache-2.0

import type { FpsUpdatePayload } from "../../src/engine/index.js";
import { tick } from "svelte";
import { activeElement, Config, createRenderer, useFocusManager, type ElementNode, type NavigableElement } from "svelte-tv-native";
import App from "./App.svelte";

type List = "grid" | "row";

const columns = 10;
const lists = {
  grid: { logicalItems: 2400, mountLimit: 90, key: "ArrowDown", stride: columns, repeatMs: 12 },
  row: { logicalItems: 1200, mountLimit: 11, key: "ArrowRight", stride: 1, repeatMs: 16 },
};
const keydowns = 96;
const idleMs = 1000;
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function distribution(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = (p: number) => sorted[Math.ceil(p * sorted.length) - 1];
  return { count: sorted.length, p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), max: sorted.at(-1) };
}

async function runPerf(textures: boolean) {
  Config.domRendererEnabled = false;
  Config.animationsEnabled = true;
  Config.preventDefaultOnHandledKeys = true;
  const scene = createRenderer({
    appWidth: 1920,
    appHeight: 1080,
    deviceLogicalPixelRatio: Math.min(innerWidth / 1920, innerHeight / 1080),
    devicePhysicalPixelRatio: Math.min(devicePixelRatio, 2),
    clearColor: 0x07080bff,
    numImageWorkers: 0,
    fpsUpdateInterval: 500,
  }, "app");
  const stopKeys = useFocusManager();
  const publishFocus = Config.setActiveElement;
  let focusAt = 0;
  let focusChanges = 0;
  Config.setActiveElement = node => {
    publishFocus(node);
    focusAt = performance.now();
    focusChanges++;
  };

  try {
    check("getCapabilities" in scene.renderer, "Expected the WebGL renderer");
    const renderer = scene.renderer;
    const capabilities = renderer.getCapabilities();
    const canvas = document.querySelector("canvas");
    check(canvas?.width === 1920 && canvas.height === 1080, "Expected a 1920×1080 canvas");
    const gl = capabilities.webGlVersion === 2 ? canvas.getContext("webgl2") : canvas.getContext("webgl");
    check(gl && !gl.isContextLost(), "Expected a live WebGL context");
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    const gpu = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) as string : null;

    const nodes = {} as Record<List, NavigableElement>;
    const layouts = { grid: 0, row: 0 };
    const records = (name: List) => Array.from({ length: lists[name].logicalItems }, (_, index) => index);
    const untilIdle = () => new Promise<void>(resolve => renderer.once("idle", () => resolve()));
    let frameCallbacks = 0;
    const samples: FpsUpdatePayload[] = [];
    renderer.on("frameTick", () => frameCallbacks++);
    renderer.on("fpsUpdate", (_target, sample: FpsUpdatePayload) => samples.push(sample));

    function inspect(name: List, index: number, focused = true) {
      const node = nodes[name];
      const tile = node.children[node.selected];
      const mounted = node.children.length;
      check(node.cursor === index && tile?.id === `${name}-${index}`, `${name}: wrong selection at ${index}`);
      if (focused) check(activeElement() === tile, `${name}: wrong focus at ${index}`);
      check(mounted > 0 && mounted <= lists[name].mountLimit, `${name}: invalid window of ${mounted} tiles`);
      return mounted;
    }

    async function focusList(name: List) {
      const tile = nodes[name].children[nodes[name].selected] as ElementNode;
      tile.setFocus();
      await tick();
      inspect(name, 0);
    }

    async function measure<T>(name: string, work: () => Promise<T>) {
      const startLayouts = { ...layouts };
      const startFrames = frameCallbacks;
      const startMemory = renderer.memoryInfo();
      renderer.setTelemetrySegment(name);
      const start = performance.now();
      const workload = await work();
      const elapsedMs = performance.now() - start;
      const callbacks = frameCallbacks - startFrames;
      const layoutCallbacks = { grid: layouts.grid - startLayouts.grid, row: layouts.row - startLayouts.row };
      const endMemory = renderer.memoryInfo();
      // Relabeling queues the final sample. The next segment's first sample confirms delivery.
      const flushed = new Promise<void>(resolve => {
        function onSample(_target: unknown, sample: FpsUpdatePayload) {
          if (sample.segment !== "between") return;
          renderer.off("fpsUpdate", onSample);
          resolve();
        }
        renderer.on("fpsUpdate", onSample);
      });
      renderer.setTelemetrySegment("between");
      await flushed;
      const segment = samples.filter(sample => sample.segment === name);
      const sum = (key: "renderedFrames" | "idleTicks" | "animatedFrames" | "animatedMs" | "uploadedTextures") =>
        segment.reduce((total, sample) => total + sample[key], 0);
      const renderedFrames = sum("renderedFrames");
      const undrawnTicks = sum("idleTicks");
      check(callbacks === renderedFrames + undrawnTicks, `${name}: frame callbacks and telemetry disagree`);
      const animatedMs = sum("animatedMs");
      const lastDraw = segment.filter(sample => sample.renderedFrames > 0).at(-1);
      return {
        elapsedMs,
        ...workload,
        frameCallbacks: callbacks,
        callbacksPerSecond: callbacks * 1000 / elapsedMs,
        renderedFrames,
        undrawnTicks,
        animatedFrames: sum("animatedFrames"),
        animatedFps: animatedMs > 0 ? sum("animatedFrames") * 1000 / animatedMs : null,
        layoutCallbacks,
        lastDraw: lastDraw ? { quads: lastDraw.quads, renderOps: lastDraw.renderOps } : null,
        uploadedTextures: sum("uploadedTextures"),
        textureMemory: { start: startMemory, end: endMemory },
      };
    }

    async function repeat(name: List) {
      const { key, stride, repeatMs } = lists[name];
      const node = nodes[name];
      const startTile = node.children[0];
      const startPosition = name === "grid" ? node.y : node.x;
      let maxMounted = inspect(name, 0);
      let handledKeydowns = 0;
      let handledRepeats = 0;
      const dispatchDelayMs: number[] = [];
      const focusLatencyMs: number[] = [];
      const start = performance.now();
      for (let i = 0; i < keydowns; i++) {
        const due = start + i * repeatMs;
        await wait(Math.max(0, Math.ceil(due - performance.now())));
        const event = new KeyboardEvent("keydown", { key, repeat: i > 0, bubbles: true, cancelable: true });
        const previousChanges = focusChanges;
        const dispatched = performance.now();
        document.dispatchEvent(event);
        if (event.defaultPrevented) {
          handledKeydowns++;
          if (event.repeat) handledRepeats++;
        }
        await tick();
        check(focusChanges === previousChanges + 1, `${name}: expected one focus change for keydown ${i + 1}`);
        dispatchDelayMs.push(dispatched - due);
        focusLatencyMs.push(focusAt - dispatched);
        maxMounted = Math.max(maxMounted, inspect(name, (i + 1) * stride));
      }
      document.dispatchEvent(new KeyboardEvent("keyup", { key, bubbles: true }));
      check(handledKeydowns === keydowns && handledRepeats === keydowns - 1, `${name}: expected all keydowns to be handled`);
      check(node.children[0] !== startTile, `${name}: expected the mounted window to advance`);
      await untilIdle();
      const finalPosition = name === "grid" ? node.y : node.x;
      if (name === "row") check(finalPosition < startPosition, "row: expected horizontal scrolling");
      return {
        key, repeatMs, scheduledKeydowns: keydowns, scheduledRepeats: keydowns - 1, handledKeydowns, handledRepeats,
        dispatchDelayMs: distribution(dispatchDelayMs), focusLatencyMs: distribution(focusLatencyMs),
        maxMounted, finalIndex: keydowns * stride, startPosition, finalPosition,
      };
    }

    const ready = untilIdle();
    scene.render(App, {
      columns, gridItems: records("grid"), rowItems: records("row"), textures,
      refs: {
        grid: node => { nodes.grid = node as NavigableElement; },
        row: node => { nodes.row = node as NavigableElement; },
      },
      onLayout: name => layouts[name]++,
    });
    await tick();
    if (textures) check(scene.rootNode.searchChildrenById("texture-control")?.src, "Expected mounted texture control");
    await focusList("grid");
    await ready;

    const idle = await measure("idle", async () => {
      const startChanges = focusChanges;
      await wait(idleMs);
      check(focusChanges === startChanges, "idle: unexpected focus change");
      return { requestedMs: idleMs, mounted: { grid: inspect("grid", 0), row: inspect("row", 0, false) } };
    });
    if (!textures) check(idle.frameCallbacks === 0 && idle.renderedFrames === 0, "idle: settled flat scene ran a frame");
    const grid = await measure("grid", () => repeat("grid"));
    const rowReady = untilIdle();
    await focusList("row");
    await rowReady;
    const row = await measure("row", () => repeat("row"));
    check(!gl.isContextLost(), "WebGL context was lost during the benchmark");
    check(grid.lastDraw?.quads && row.lastDraw?.quads, "Expected both active cases to draw scene quads");
    const textureProbe = textures ? {
      uploadAttempts: samples.reduce((total, sample) => total + sample.uploadedTextures, 0),
    } : null;
    if (textureProbe) check(textureProbe.uploadAttempts > 0, "Expected the texture probe to exercise renderer uploads");
    return { gpu, capabilities, lists, cases: { idle, grid, row }, textureProbe };
  } finally {
    Config.setActiveElement = publishFocus;
    stopKeys();
    await scene.destroy();
  }
}

declare global {
  interface Window {
    runPerf: typeof runPerf;
  }
}

window.runPerf = runPerf;
