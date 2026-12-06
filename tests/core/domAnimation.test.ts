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

it("requests a culled child image while its animated parent crosses the viewport", () => {
  const { w } = renderer.root;
  const parent = renderer.createNode({ parent: renderer.root, x: 2 * w, w: 10, h: 10 });
  const child = renderer.createNode({ parent, w: 10, h: 10, src: "image.png" });
  const img = child.div!.querySelector("img")!;
  const entered = vi.fn();
  const exited = vi.fn();
  child.on("inViewport", entered);
  child.on("outOfViewport", exited);

  expect(child.renderState).toBe(2);
  expect(img.getAttribute("src")).toBeNull();

  const animation = parent.animate({ x: -w }, { duration: 128 }).start();
  vi.advanceTimersByTime(64);

  expect(img.getAttribute("src")).toBe("image.png");
  expect(entered).toHaveBeenCalledTimes(1);
  expect(exited).not.toHaveBeenCalled();

  vi.advanceTimersByTime(48);

  expect(child.renderState).toBe(2);
  expect(exited).toHaveBeenCalledTimes(1);

  vi.advanceTimersByTime(16);
  expect(animation.state).toBe("stopped");
  expect(child.renderState).toBe(2);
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

it("holds the completed leg through repeatDelay and plays repeat times in total", async () => {
  const node = renderer.createNode({ parent: renderer.root, w: 10, h: 10 });
  const animation = node.animate(
    { x: 100 },
    { duration: 32, delay: 20, repeat: 2, repeatDelay: 44 },
  ).start();
  const stopped = animation.waitUntilStopped();

  vi.advanceTimersByTime(64);
  expect(node.x).toBe(100);
  vi.advanceTimersByTime(32);
  expect(node.x).toBe(100);
  expect(animation.state).toBe("running");

  vi.advanceTimersByTime(16);
  expect(node.x).toBe(12.5);
  vi.advanceTimersByTime(32);
  expect(animation.state).toBe("stopped");
  expect(node.x).toBe(100);
  expect(vi.getTimerCount()).toBe(0);
  await stopped;
});

it("repeats both legs of a reverse run before resolving its waiter", async () => {
  const node = renderer.createNode({
    parent: renderer.root,
    w: 10,
    h: 10,
    scaleY: 2,
  });
  const animation = node.animate(
    { scale: 3 },
    { duration: 32, delay: 20, repeat: 2, repeatDelay: 44, stopMethod: "reverse" },
  ).start();
  const stopped = vi.fn();
  const done = animation.waitUntilStopped().then(stopped);

  vi.advanceTimersByTime(80);
  expect([node.scaleX, node.scaleY]).toEqual([3, 3]);
  vi.advanceTimersByTime(16);
  expect([node.scaleX, node.scaleY]).toEqual([2.25, 2.625]);
  vi.advanceTimersByTime(64);
  expect([node.scaleX, node.scaleY]).toEqual([1, 2]);
  await Promise.resolve();
  expect(stopped).not.toHaveBeenCalled();

  vi.advanceTimersByTime(16);
  expect([node.scaleX, node.scaleY]).toEqual([1.25, 2.125]);
  vi.advanceTimersByTime(48);
  expect([node.scaleX, node.scaleY]).toEqual([3, 3]);
  vi.advanceTimersByTime(48);
  expect([node.scaleX, node.scaleY]).toEqual([1, 2]);
  expect(animation.state).toBe("stopped");
  await done;
  expect(stopped).toHaveBeenCalledTimes(1);
});

it("ping-pongs a loop using delay rather than repeatDelay", () => {
  const node = renderer.createNode({ parent: renderer.root, w: 10, h: 10 });
  const animation = node.animate(
    { x: 100 },
    { duration: 40, delay: 20, repeatDelay: 100, loop: true, stopMethod: "reverse" },
  ).start();

  vi.advanceTimersByTime(64);
  expect(node.x).toBeCloseTo(90);
  vi.advanceTimersByTime(16);
  expect(node.x).toBeCloseTo(90);
  vi.advanceTimersByTime(16);
  expect(node.x).toBeCloseTo(60);
  vi.advanceTimersByTime(32);
  expect(node.x).toBeCloseTo(20);

  animation.stop();
  expect(vi.getTimerCount()).toBe(0);
  expect(node.x).toBeCloseTo(20);
});

it("advances a zero-duration reverse loop one leg per frame", () => {
  const node = renderer.createNode({ parent: renderer.root, w: 10, h: 10 });
  node.animate(
    { x: 100 },
    { duration: 0, loop: true, stopMethod: "reverse" },
  ).start();

  vi.advanceTimersByTime(16);
  expect(node.x).toBe(100);
  vi.advanceTimersByTime(16);
  expect(node.x).toBe(0);
  vi.advanceTimersByTime(16);
  expect(node.x).toBe(100);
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

it("defers a zero-duration retarget from a viewport listener to the next frame", () => {
  const node = renderer.createNode({
    parent: renderer.root,
    w: 10,
    h: 10,
    src: "image.png",
  });
  const settings = { duration: 0 };
  node.once("outOfViewport", () => node.animateProp("x", 0, settings));
  const animation = node.animateProp("x", -20, settings);

  vi.advanceTimersByTime(16);
  expect(node.x).toBe(-20);
  expect(animation.state).toBe("running");

  vi.advanceTimersByTime(16);
  expect(node.x).toBe(0);
  expect(animation.state).toBe("stopped");
  expect(vi.getTimerCount()).toBe(0);
});

it("adapts a reused prop transition to the time since the last target, capped by duration", () => {
  const node = renderer.createNode({ parent: renderer.root, w: 10, h: 10 });
  const settings = { duration: 128, delay: 20, adaptiveDuration: true };
  const animation = node.animateProp("x", 128, settings);
  const stopped = animation.waitUntilStopped();
  vi.advanceTimersByTime(32);
  expect(node.x).toBe(12);

  expect(node.animateProp("x", 76, settings)).toBe(animation);
  expect(animation.waitUntilStopped()).toBe(stopped);
  vi.advanceTimersByTime(16);
  expect(node.x).toBe(44);
  node.animateProp("x", 60, settings);
  vi.advanceTimersByTime(16);
  expect(node.x).toBe(60);
  expect(animation.state).toBe("stopped");

  vi.advanceTimersByTime(48);
  node.animateProp("x", 124, settings);
  vi.advanceTimersByTime(16);
  expect(node.x).toBe(60);
  vi.advanceTimersByTime(48);
  expect(node.x).toBe(104);
  vi.advanceTimersByTime(32);
  expect(node.x).toBe(124);

  vi.advanceTimersByTime(160);
  node.animateProp("x", 252, settings);
  vi.advanceTimersByTime(64);
  expect(node.x).toBe(168);
});

it("allows a same-tick adaptive retarget to finish with zero duration", () => {
  const node = renderer.createNode({ parent: renderer.root, w: 10, h: 10 });
  const settings = { duration: 128, adaptiveDuration: true, stopMethod: "reverse" } as const;
  const animation = node.animateProp("x", 100, settings);
  node.animateProp("x", 200, settings);

  vi.advanceTimersByTime(16);
  expect(node.x).toBe(200);
  expect(animation.state).toBe("running");
  vi.advanceTimersByTime(16);
  expect(node.x).toBe(0);
  expect(animation.state).toBe("stopped");
  expect(vi.getTimerCount()).toBe(0);
});

it("retargets a paused reverse run from its painted value without resetting its pending delay", async () => {
  const node = renderer.createNode({ parent: renderer.root, w: 10, h: 10 });
  const settings = { duration: 32, delay: 48, stopMethod: "reverse" } as const;
  const animation = node.animateProp("x", 100, settings);
  const stopped = animation.waitUntilStopped();

  vi.advanceTimersByTime(96);
  animation.pause();
  vi.advanceTimersByTime(160);
  expect(vi.getTimerCount()).toBe(0);
  expect(node.x).toBe(100);

  expect(node.animateProp("x", 20, settings)).toBe(animation);
  expect(animation.waitUntilStopped()).toBe(stopped);
  vi.advanceTimersByTime(32);
  expect(node.x).toBe(100);
  vi.advanceTimersByTime(16);
  expect(node.x).toBe(60);
  vi.advanceTimersByTime(16);
  expect(node.x).toBe(20);
  expect(animation.state).toBe("running");
  vi.advanceTimersByTime(80);
  expect(node.x).toBe(100);
  expect(animation.state).toBe("stopped");
  await stopped;
});
