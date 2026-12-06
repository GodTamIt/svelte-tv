// SPDX-License-Identifier: BSD-2-Clause
// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DOMRendererMain } from "../../src/core/dom-renderer/domRenderer.js";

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

it("runs an animation only once it is started", async () => {
  const node = renderer.createNode({ parent: renderer.root, w: 10, h: 10 });
  const animation = node.animate({ x: 100 }, { duration: 50 });

  vi.advanceTimersByTime(100);
  expect(node.x).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
  await animation.waitUntilStopped();

  animation.start();
  vi.advanceTimersByTime(100);
  expect(node.x).toBe(100);
  expect(animation.state).toBe("stopped");
});

it("schedules no frames while every animation is paused", () => {
  const node = renderer.createNode({ parent: renderer.root, w: 10, h: 10 });
  const animation = node.animate({ x: 100 }, { duration: 100 }).start();
  vi.advanceTimersByTime(48);
  animation.pause();
  vi.advanceTimersByTime(48);
  const x = node.x;

  expect(vi.getTimerCount()).toBe(0);
  animation.start();
  vi.advanceTimersByTime(16);
  expect(node.x).toBeGreaterThan(x);
  vi.advanceTimersByTime(100);
  expect(node.x).toBe(100);
});

it("stops a paused animation when its renderer is destroyed", async () => {
  const node = renderer.createNode({ parent: renderer.root, w: 10, h: 10 });
  const animation = node.animate({ x: 100 }, { loop: true }).start();
  const stopped = animation.waitUntilStopped();
  animation.pause();

  renderer.destroy();

  expect(animation.state).toBe("stopped");
  await stopped;
});

it("animates scale from the node's current scale", () => {
  const node = renderer.createNode({ parent: renderer.root, w: 10, h: 10 });
  node.animate({ scale: 1.2 }, { duration: 100 }).start();

  vi.advanceTimersByTime(50);
  const midway = /^scale\((.+)\)$/.exec(node.div!.style.transform)?.[1];
  expect(Number(midway)).toBeCloseTo(1.1, 1);
  expect([node.scaleX, node.scaleY]).toEqual([Number(midway), Number(midway)]);
  vi.advanceTimersByTime(100);
  expect(node.scale).toBe(1.2);
  expect(node.div!.style.transform).toBe("scale(1.2)");

  node.scale = 1;
  expect(node.div!.style.transform).toBe("");
});

it("writes mount and pivot through to their axes", () => {
  const node = renderer.createNode({ parent: renderer.root, w: 10, h: 10 });

  node.mount = 0.5;
  node.pivot = 0;

  expect([node.mountX, node.mountY]).toEqual([0.5, 0.5]);
  expect([node.pivotX, node.pivotY]).toEqual([0, 0]);
  expect(node.div!.style.transform).toBe("translateX(-50%) translateY(-50%)");
});

it("rotates and scales about the pivot", () => {
  const node = renderer.createNode({ parent: renderer.root, w: 10, h: 10, scale: 2, pivot: 0 });
  expect(node.div!.style.transformOrigin).toBe("0% 0%");

  node.pivotX = 1;
  expect(node.div!.style.transformOrigin).toBe("100% 0%");

  node.pivot = 0.5;
  expect(node.div!.style.transformOrigin).toBe("");
});

it("replaces a gradient with a solid color", () => {
  const node = renderer.createNode({
    parent: renderer.root,
    w: 10,
    h: 10,
    colorTop: 0xff0000ff,
    colorBottom: 0x0000ffff,
  });
  expect(node.div!.getAttribute("style")).toContain("linear-gradient");

  node.color = 0x00ff00ff;
  expect(node.div!.getAttribute("style")).not.toContain("gradient");
  expect(node.div!.style.backgroundColor).toBe("rgb(0, 255, 0)");
  expect([node.colorTop, node.colorBottom, node.colorTl, node.colorBr]).toEqual(
    Array(4).fill(0x00ff00ff),
  );
});

it("animates a gradient to a solid color", () => {
  const node = renderer.createNode({
    parent: renderer.root,
    w: 10,
    h: 10,
    colorTop: 0xff0000ff,
    colorBottom: 0x0000ffff,
  });

  node.animate({ color: 0x00ff00ff }, { duration: 50 }).start();
  vi.advanceTimersByTime(100);

  expect(node.div!.getAttribute("style")).not.toContain("gradient");
  expect(node.div!.style.backgroundColor).toBe("rgb(0, 255, 0)");
});

it("stops a prop's animation when animateProp replaces it", () => {
  const node = renderer.createNode({ parent: renderer.root, w: 10, h: 10 });
  const first = node.animateProp("x", 100, { duration: 600 });
  vi.advanceTimersByTime(100);

  const second = node.animateProp("x", 0, { duration: 100 });
  expect(first.state).toBe("stopped");
  vi.advanceTimersByTime(1000);

  expect(second.state).toBe("stopped");
  expect(node.x).toBe(0);
});
