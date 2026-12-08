// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { activeElement, Config, createRenderer, type ElementNode } from "svelte-tv-native";
import { createMemoryRouter, type Router } from "svelte-tv-native/primitives/router";
import FadePage from "./FadePage.svelte";
import MemoryScene from "./MemoryScene.svelte";

vi.mock("../../src/core/env.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/core/env.js")>(),
  DOM_RENDERING: true,
}));

const initialConfig = { ...Config };
let scene: ReturnType<typeof createRenderer>;
let router: Router;

function find(id: string, node: ElementNode = scene.rootNode): ElementNode | undefined {
  if (node.id === id) return node;
  for (const child of node.children) {
    const found = find(id, child as ElementNode);
    if (found) return found;
  }
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  Config.animationsEnabled = true;
  Config.domRendererEnabled = true;
  scene = createRenderer({ appWidth: 1920, appHeight: 1080 }, document.createElement("div"));
  router = createMemoryRouter("/a");
  scene.render(MemoryScene, {
    keys: document.createElement("div"),
    router,
    routes: [{ path: "/a", component: FadePage }, { path: "/b", component: FadePage }],
  });
  await vi.advanceTimersByTimeAsync(0);
});

afterEach(async () => {
  const done = scene.destroy();
  await vi.runAllTimersAsync();
  await done;
  vi.useRealTimers();
  Config.animationsEnabled = initialConfig.animationsEnabled;
  Config.domRendererEnabled = initialConfig.domRendererEnabled;
});

it("plays a page's own transitions as the router swaps it", async () => {
  const first = find("/a")!;
  router.navigate("/b");
  await vi.advanceTimersByTimeAsync(50);
  expect(find("/a")).toBe(first);
  expect(first.alpha).toBeLessThan(1);
  expect(find("/b")!.x).toBeGreaterThan(0);
  expect(activeElement()?.id).toBe("/b:first");

  await vi.advanceTimersByTimeAsync(100);
  expect(find("/a")).toBeUndefined();
  expect(find("/b")!.x).toBe(0);
});
