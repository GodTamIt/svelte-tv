// SPDX-License-Identifier: Apache-2.0
import { expect, it } from "vitest";
import { FrameLoop, type LoopHost } from "../../src/engine/core/loop.js";
import type { Platform } from "../../src/engine/platform/Platform.js";

/** A clock, an animation frame queue and timers, advanced by hand. */
function harness(delay: number) {
  let time = 0;
  let frames: ((time: number) => void)[] = [];
  const timers: { at: number; callback: () => void }[] = [];
  const platform = {
    now: () => time,
    hidden: () => false,
    requestAnimationFrame(callback: (time: number) => void) {
      frames.push(callback);
      return frames.length;
    },
    cancelAnimationFrame() {},
    setTimeout(callback: () => void, ms: number) {
      timers.push({ at: time + ms, callback });
    },
  } as unknown as Platform;
  let dirty = false;
  let maintained: number[] = [];
  const host: LoopHost = {
    needsFrame: () => dirty,
    animating: () => false,
    frame() { dirty = false; },
    idle() {},
    paused() {},
    maintain() { maintained.push(time); },
    error(error) { throw error; },
  };
  const loop = new FrameLoop(platform, host);
  loop.idleMaintenanceDelay = delay;
  /** Advance the clock to `to`, running the timers due on the way. */
  const advance = (to: number) => {
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers[0];
      if (next === undefined || next.at > to) break;
      timers.shift();
      time = next.at;
      next.callback();
    }
    time = to;
  };
  /** Request a frame at `at` and draw it there: the loop goes idle after it. */
  const draw = (at: number) => {
    advance(at);
    dirty = true;
    loop.schedule();
    const pending = frames;
    frames = [];
    for (const frame of pending) frame(time);
  };
  return { loop, advance, draw, maintained: () => maintained };
}

it("runs idle maintenance only once the loop has stayed idle for the delay", () => {
  const { advance, draw, maintained } = harness(500);
  draw(100);
  advance(599);
  expect(maintained()).toEqual([]);
  advance(2000);
  expect(maintained()).toEqual([600]);
});

it("restarts the wait when a frame wakes the loop, and runs once per idle period", () => {
  const { advance, draw, maintained } = harness(500);
  draw(0);
  // A key press animates and goes idle again inside the first wait.
  draw(300);
  draw(316);
  advance(815);
  expect(maintained()).toEqual([]);
  advance(5000);
  expect(maintained()).toEqual([816]);

  draw(6000);
  advance(9000);
  expect(maintained()).toEqual([816, 6500]);
});

it("skips maintenance while paused until a later idle period", () => {
  const { loop, advance, draw, maintained } = harness(500);
  draw(0);
  loop.pause(true);
  draw(10);
  advance(2000);
  expect(maintained()).toEqual([]);

  loop.resume();
  draw(3000);
  advance(4000);
  expect(maintained()).toEqual([3500]);
});
