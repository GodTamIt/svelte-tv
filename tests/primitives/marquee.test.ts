// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
//
// Focus moving along a row turns each title's marquee on and straight off again.
// Until it has held, a marquee must stay one ellipsized line: laying out and
// measuring the full line on every key press cost a TV about 10 ms a card.

import { flushSync } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Config } from "../../src/core/config.js";
import { createRenderer } from "../../src/mount.js";
import { setTasksEnabled } from "../../src/tasks.js";
import Scene from "./MarqueeScene.svelte";

vi.mock("../../src/core/env.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/core/env.js")>(),
  DOM_RENDERING: true,
}));

const animationsEnabled = Config.animationsEnabled;
let scene: ReturnType<typeof createRenderer> | undefined;

afterEach(async () => {
  await scene?.destroy();
  scene = undefined;
  Config.domRendererEnabled = false;
  Config.animationsEnabled = animationsEnabled;
  vi.useRealTimers();
});

function setup() {
  vi.useFakeTimers();
  Config.domRendererEnabled = true;
  Config.animationsEnabled = false;
  scene = createRenderer({}, document.createElement("div"));
  setTasksEnabled(false);
  const app = scene.render(Scene, {});
  flushSync();
  const marquee = scene.rootNode.searchChildrenById("marquee")!;
  return { app, lines: () => marquee.children.length, clipped: () => marquee.clipping };
}

describe("Marquee", () => {
  it("lays out only the ellipsized line while focus passes over it", () => {
    const { app, lines, clipped } = setup();
    expect(lines()).toBe(1);
    expect(clipped()).toBeFalsy();
    flushSync(() => app.focus(true));
    vi.advanceTimersByTime(200);
    flushSync();
    expect(lines()).toBe(1);
    flushSync(() => app.focus(false));
    vi.advanceTimersByTime(1000);
    flushSync();
    expect(lines()).toBe(1);
  });

  it("measures the full line once marquee holds", () => {
    const { app, lines, clipped } = setup();
    flushSync(() => app.focus(true));
    expect(clipped()).toBe(true);
    vi.advanceTimersByTime(250);
    flushSync();
    expect(lines()).toBe(2);
    flushSync(() => app.focus(false));
    expect(lines()).toBe(1);
  });
});
