// SPDX-License-Identifier: BSD-2-Clause
// @vitest-environment jsdom

import { flushSync } from "svelte";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Config } from "../../src/core/config.js";
import type { ElementNode } from "../../src/core/elementNode.js";
import { createRenderer } from "../../src/mount.js";
import TransitionScene from "./TransitionScene.svelte";

vi.mock("../../src/core/env.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/core/env.js")>(),
  DOM_RENDERING: true,
}));

const initialConfig = { ...Config };
let scene: ReturnType<typeof createRenderer>;

function find(id: string, node: ElementNode = scene.rootNode): ElementNode | undefined {
  if (node.id === id) return node;
  for (const child of node.children) {
    const found = find(id, child as ElementNode);
    if (found) return found;
  }
}

const settle = () => vi.advanceTimersByTimeAsync(0);
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  Config.domRendererEnabled = true;
  Config.animationsEnabled = true;
  scene = createRenderer({}, document.createElement("div"));
});

afterEach(async () => {
  const done = scene.destroy();
  await vi.runAllTimersAsync();
  await done;
  vi.useRealTimers();
  Config.domRendererEnabled = initialConfig.domRendererEnabled;
  Config.animationsEnabled = initialConfig.animationsEnabled;
});

it("skips the intro of what renders with its block", async () => {
  scene.render(TransitionScene, { shown: true });
  await settle();
  expect(find("both")!.alpha).toBe(0.8);
});

it("fades in from nothing and out before the block goes", async () => {
  const app = scene.render(TransitionScene, {});
  await settle();
  app.show(true);
  flushSync();
  await settle();
  const node = find("both")!;
  expect(node.alpha).toBe(0);
  await advance(50);
  expect(node.alpha).toBeGreaterThan(0.2);
  expect(node.alpha).toBeLessThan(0.6);
  await advance(100);
  expect(node.alpha).toBe(0.8);

  app.show(false);
  flushSync();
  await advance(50);
  expect(find("both")).toBe(node);
  expect(node.alpha).toBeLessThan(0.6);
  expect(node.skipFocus).toBe(true);
  await advance(100);
  expect(find("both")).toBeUndefined();
});

it("reverses an interrupted outro on the same node", async () => {
  const app = scene.render(TransitionScene, { shown: true });
  await settle();
  const node = find("both")!;
  app.show(false);
  flushSync();
  await advance(50);
  const midway = node.alpha;
  app.show(true);
  flushSync();
  await advance(16);
  expect(find("both")).toBe(node);
  expect(node.alpha).toBeGreaterThan(midway!);
  expect(node.skipFocus).toBeFalsy();
  await advance(100);
  expect(node.alpha).toBe(0.8);
});

it("flies in and fades out with separate directives", async () => {
  const app = scene.render(TransitionScene, {});
  await settle();
  app.show(true);
  flushSync();
  await settle();
  const node = find("pair")!;
  expect(node.x).toBe(70);
  await advance(150);
  expect(node.x).toBe(20);

  app.show(false);
  flushSync();
  await advance(50);
  expect(find("pair")).toBe(node);
  expect(node.alpha).toBeLessThan(1);
});

it("plays a local outro only when its own block goes", async () => {
  const app = scene.render(TransitionScene, {});
  await settle();
  app.nest(true, false);
  flushSync();
  await advance(50);
  expect(find("local")).toBeDefined();
  await advance(100);
  expect(find("local")).toBeUndefined();

  app.nest(true, true);
  flushSync();
  await settle();
  app.nest(false);
  flushSync();
  await advance(50);
  // The global outro holds the outer block, and with it the local node.
  expect(find("global")!.alpha).toBeLessThan(1);
  expect(find("local")!.alpha).toBe(1);
  await advance(100);
  expect(find("outer")).toBeUndefined();
});
