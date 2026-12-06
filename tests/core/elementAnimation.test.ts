// SPDX-License-Identifier: BSD-2-Clause
// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DOMRendererMain } from "../../src/core/dom-renderer/domRenderer.js";
import { ElementNode } from "../../src/core/elementNode.js";

let renderer: DOMRendererMain;

beforeEach(() => {
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "performance",
    ],
  });
  renderer = new DOMRendererMain({}, document.createElement("div"));
});

afterEach(() => {
  renderer.destroy();
  vi.useRealTimers();
});

function renderedNode() {
  const node = new ElementNode("view");
  node.lng = renderer.createNode({ parent: renderer.root, w: 10, h: 10 });
  node.rendered = true;
  return node;
}

it("lets a new transition of a prop replace the running one", () => {
  const node = renderedNode();
  node.transition = { x: { duration: 600 } };
  node.x = 100;
  vi.advanceTimersByTime(100);

  node.transition = { x: { duration: 100 } };
  node.x = 0;
  vi.advanceTimersByTime(1000);

  expect(node.lng.x).toBe(0);
});

it("retargets a running transition with the same settings", () => {
  const node = renderedNode();
  node.transition = { x: { duration: 600 } };
  node.x = 100;
  vi.advanceTimersByTime(300);

  node.x = 0;
  vi.advanceTimersByTime(300);
  expect(node.lng.x).toBeGreaterThan(0);
  vi.advanceTimersByTime(1000);

  expect(node.lng.x).toBe(0);
});

it("stops a running chain when a new one starts", async () => {
  const node = renderedNode();
  void node.chain({ x: 100 }, { duration: 100 }).chain({ x: 200 }, { duration: 100 }).start();
  await vi.advanceTimersByTimeAsync(50);
  const x = node.lng.x;

  const done = node.chain({ y: 100 }, { duration: 100 }).start();
  await vi.advanceTimersByTimeAsync(500);
  await done;

  expect(node.lng.x).toBe(x);
  expect(node.lng.y).toBe(100);
});

it("ends a chain when its node is destroyed", async () => {
  const node = renderedNode();
  void node.chain({ x: 100 }, { duration: 100 }).chain({ x: 200 }, { duration: 100 }).start();
  await vi.advanceTimersByTimeAsync(50);
  const x = node.lng.x;

  node.destroy();
  await vi.advanceTimersByTimeAsync(500);

  expect(node.lng.x).toBe(x);
  expect(vi.getTimerCount()).toBe(0);
});

it("reports a transition stopped when its animation stops", async () => {
  const node = renderedNode();
  const stopped = vi.fn();
  node.onAnimation = { stopped };
  node.transition = { x: { duration: 100 } };
  node.x = 100;
  await vi.advanceTimersByTimeAsync(50);

  node.x = 0;
  await vi.advanceTimersByTimeAsync(80);
  expect(stopped).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(100);

  expect(stopped).toHaveBeenCalledOnce();
  expect(stopped).toHaveBeenCalledWith("x", 0);
});

it("does not report a transition stopped after its node is destroyed", async () => {
  const node = renderedNode();
  const stopped = vi.fn();
  node.onAnimation = { stopped };
  node.transition = { x: { duration: 100 } };
  node.x = 100;
  await vi.advanceTimersByTimeAsync(50);

  node.destroy();
  await vi.advanceTimersByTimeAsync(500);

  expect(stopped).not.toHaveBeenCalled();
});

it("starts no transition for a prop set to the value it already has", () => {
  const node = renderedNode();
  const animating = vi.fn();
  node.onAnimation = { animating };
  node.transition = { x: { duration: 100 } };
  node.x = 100;
  vi.advanceTimersByTime(200);
  expect(animating).toHaveBeenCalledOnce();

  node.x = 100;
  expect(animating).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
