// SPDX-License-Identifier: Apache-2.0

import { afterEach, expect, it, vi } from "vitest";
import type { KeyBridge } from "../../hosts/nativescript/app/KeyBridge.js";
import { startNativeGallery } from "../../hosts/nativescript/app/startup.js";

afterEach(() => vi.useRealTimers());

function host() {
  const trace: string[] = [];
  const events = new Map<string, () => void>();
  const canvas = { width: 0, height: 0, getContext: () => null, getActualSize: () => ({ width: 800, height: 450 }) };
  const application = {
    on(type: string, handler: () => void) {
      trace.push(`bind ${type}`);
      events.set(type, handler);
    },
    off(type: string, handler: () => void) {
      if (events.get(type) === handler) events.delete(type);
    },
  };
  const keyTarget = {
    dispatchEvent(event: { type: string; key: string; repeat: boolean }) {
      trace.push(`${event.type} ${event.key}${event.repeat ? " repeat" : ""}`);
      return true;
    },
  };
  return { canvas, application, keyTarget, events, trace, screen: { widthDIPs: 960, heightDIPs: 540 } };
}

it("binds lifecycle and input before scene boot, releasing held keys before immediate pause", async () => {
  vi.useFakeTimers();
  const runtime = host();
  const { canvas, events, trace } = runtime;
  const renderer = { pause: ({ immediate }: { immediate: boolean }) => trace.push(`pause ${immediate}`), resume: () => trace.push("resume") };
  let bridge!: KeyBridge;
  await startNativeGallery({
    ...runtime,
    loadScene() {
      trace.push("load scene");
      return {
        getRenderer: () => renderer,
        async startNativeScene(options) {
          expect(options).toEqual({ canvas, width: 800, height: 450 });
          trace.push("start scene");
        },
      };
    },
    bindInput(keys) {
      trace.push("bind input");
      bridge = keys;
      return () => {};
    },
  });
  expect(trace).toEqual(["load scene", "bind suspend", "bind resume", "bind input", "start scene"]);
  trace.length = 0;
  bridge.down("ArrowRight");
  vi.advanceTimersByTime(480);
  events.get("suspend")!();
  bridge.up("ArrowRight");
  vi.advanceTimersByTime(1000);
  events.get("resume")!();
  expect(trace).toEqual([
    "keydown ArrowRight", "keydown ArrowRight repeat", "keydown ArrowRight repeat",
    "keyup ArrowRight", "pause true", "resume",
  ]);
});

it("unwinds installed adapters and repeat timers after a rejected scene start", async () => {
  vi.useFakeTimers();
  const runtime = host();
  const { canvas, events, trace } = runtime;
  canvas.getActualSize = () => ({ width: 0, height: 0 });
  runtime.screen = { widthDIPs: 390, heightDIPs: 844 };
  const cause = new Error("font load failed");
  const stopInput = vi.fn();
  const boot = startNativeGallery({
    ...runtime,
    loadScene: () => ({
      getRenderer: () => undefined,
      async startNativeScene(options) {
        expect(options).toEqual({ canvas, width: 844, height: 390 });
        throw cause;
      },
    }),
    bindInput(keys) {
      keys.down("Enter");
      return stopInput;
    },
  });
  await expect(boot).rejects.toBe(cause);
  expect(stopInput).toHaveBeenCalledOnce();
  expect(events.size).toBe(0);
  vi.advanceTimersByTime(1000);
  expect(trace.slice(2)).toEqual(["keydown Enter", "keyup Enter"]);
});
