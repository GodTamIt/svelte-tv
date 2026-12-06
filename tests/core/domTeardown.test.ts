// SPDX-License-Identifier: BSD-2-Clause
// @vitest-environment jsdom

import { tick } from "svelte";
import { expect, it, vi } from "vitest";
import { activeElement } from "../../src/core/activeElement.js";
import { Config } from "../../src/core/config.js";
import { DOMNode, DOMRendererMain } from "../../src/core/dom-renderer/domRenderer.js";
import { ElementNode } from "../../src/core/elementNode.js";
import { focusPath } from "../../src/core/focusManager.js";
import { createRenderer } from "../../src/mount.js";
import Scene from "./DomTeardownScene.svelte";

vi.mock("../../src/core/env.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/core/env.js")>(),
  DOM_RENDERING: true,
}));

it("tears down the real DOM backend and mounts a fresh scene without changing host DOM", async () => {
  const bodyStyle = document.body.getAttribute("style");
  document.body.style.color = "blue";
  const expectedBodyStyle = document.body.getAttribute("style");
  const host = document.body.appendChild(document.createElement("section"));
  host.style.position = "relative";
  const expectedHostStyle = host.getAttribute("style");
  const retained = host.appendChild(document.createElement("button"));
  const retainedCanvas = document.body.appendChild(document.createElement("canvas"));
  const firstCanvasCount = document.body.querySelectorAll("canvas").length;
  const resizeObserve = vi.fn();
  const resizeDisconnect = vi.fn();
  vi.stubGlobal("ResizeObserver", class {
    observe = resizeObserve;
    disconnect = resizeDisconnect;
  });
  const mutationDisconnect = vi.spyOn(MutationObserver.prototype, "disconnect");
  const windowAdd = vi.spyOn(window, "addEventListener");
  const windowRemove = vi.spyOn(window, "removeEventListener");
  const fontsDescriptor = Object.getOwnPropertyDescriptor(document, "fonts");
  const fonts = Object.assign(new EventTarget(), { status: "loaded" });
  const fontAdd = vi.spyOn(fonts, "addEventListener");
  const fontRemove = vi.spyOn(fonts, "removeEventListener");
  Object.defineProperty(document, "fonts", { value: fonts, configurable: true });
  const originalDomRendererEnabled = Config.domRendererEnabled;
  Config.domRendererEnabled = true;
  let scene: ReturnType<typeof createRenderer> | undefined;

  try {
    scene = createRenderer({}, host);
    const first = scene.renderer;
    if (!(first instanceof DOMRendererMain)) throw new Error("Expected the DOM renderer");
    const firstRect = vi.spyOn(first.canvas, "getBoundingClientRect");
    const firstIdle = vi.fn();
    first.on("idle", firstIdle);
    scene.render(Scene);
    await tick();
    const focused = activeElement();
    expect(focused?.id).toBe("focus-target");
    expect(focusPath()[0]).toBe(focused);
    expect(host.children).toHaveLength(2);
    expect(document.body.querySelectorAll("canvas")).toHaveLength(firstCanvasCount + 1);
    expect(resizeObserve).toHaveBeenCalledWith(first.canvas);
    expect(fontAdd).toHaveBeenCalledWith("loadingdone", expect.any(Function));
    first.canvas.setAttribute("data-test", "attached");
    await Promise.resolve();
    expect(firstRect).toHaveBeenCalled();

    await scene.destroy();
    first.destroy();
    expect(mutationDisconnect).toHaveBeenCalledTimes(1);
    expect(resizeDisconnect).toHaveBeenCalledTimes(1);
    const resizeListener = windowAdd.mock.calls.find(([event]) => event === "resize");
    expect(resizeListener?.[1]).toBeTypeOf("function");
    expect(windowRemove).toHaveBeenCalledWith("resize", resizeListener![1]);
    expect(fontRemove).toHaveBeenCalledWith("loadingdone", fontAdd.mock.calls[0]![1]);
    expect(Array.from(host.children)).toEqual([retained]);
    expect(host.getAttribute("style")).toBe(expectedHostStyle);
    expect(document.body.getAttribute("style")).toBe(expectedBodyStyle);
    expect(retainedCanvas.parentNode).toBe(document.body);
    expect(document.body.querySelectorAll("canvas")).toHaveLength(firstCanvasCount);
    expect(activeElement()).toBeUndefined();
    expect(focusPath()).toEqual([]);
    expect(focused?.states.has(Config.focusStateKey)).toBe(false);

    scene = createRenderer({}, host);
    const second = scene.renderer;
    const secondRect = vi.spyOn(second.canvas, "getBoundingClientRect");
    firstRect.mockClear();
    first.canvas.setAttribute("data-test", "detached");
    window.dispatchEvent(new Event("resize"));
    await Promise.resolve();
    expect(firstRect).not.toHaveBeenCalled();
    expect(secondRect).toHaveBeenCalledTimes(1);
    first.emit("idle", undefined);
    expect(firstIdle).not.toHaveBeenCalled();
    scene.render(Scene);
    await tick();
    expect(activeElement()?.id).toBe("focus-target");
    expect(activeElement()).not.toBe(focused);
  } finally {
    await scene?.destroy();
    Config.domRendererEnabled = originalDomRendererEnabled;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    if (fontsDescriptor) Object.defineProperty(document, "fonts", fontsDescriptor);
    else Reflect.deleteProperty(document, "fonts");
    host.remove();
    retainedCanvas.remove();
    if (bodyStyle === null) document.body.removeAttribute("style");
    else document.body.setAttribute("style", bodyStyle);
  }
});

it("stops animations in a destroyed subtree without stopping its siblings", async () => {
  vi.useFakeTimers();
  const renderer = new DOMRendererMain({}, document.createElement("div"));
  try {
    const parent = renderer.createNode({ parent: renderer.root });
    const child = renderer.createNode({ parent });
    const sibling = renderer.createNode({ parent: renderer.root });
    if (!(parent instanceof DOMNode) || !(child instanceof DOMNode)) throw new Error("Expected DOM nodes");
    const removed = child.animate({ x: 100 }, { loop: true }).start();
    const alsoRemoved = child.animate({ y: 100 }, { loop: true }).start();
    const retained = sibling.animate({ x: 100 }, { duration: 1 }).start();
    const overriding = sibling.animate({ x: 200 }, { duration: 1 }).start();
    const stopped = removed.waitUntilStopped();

    parent.destroy();

    expect(child.destroyed).toBe(true);
    expect(removed.state).toBe("stopped");
    expect(alsoRemoved.state).toBe("stopped");
    expect(retained.state).toBe("running");
    expect(overriding.state).toBe("running");
    await stopped;

    vi.advanceTimersToNextTimer();
    expect(retained.state).toBe("stopped");
    expect(overriding.state).toBe("stopped");
    expect(sibling.x).toBe(200);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    renderer.destroy();
    vi.useRealTimers();
  }
});

it("releases queued text measurements and font listeners when a subtree is destroyed", () => {
  vi.useFakeTimers();
  const fontsDescriptor = Object.getOwnPropertyDescriptor(document, "fonts");
  const fonts = Object.assign(new EventTarget(), { status: "loaded" });
  const fontAdd = vi.spyOn(fonts, "addEventListener");
  const fontRemove = vi.spyOn(fonts, "removeEventListener");
  Object.defineProperty(document, "fonts", { value: fonts, configurable: true });
  const renderer = new DOMRendererMain({}, document.createElement("div"));
  try {
    const parent = renderer.createNode({ parent: renderer.root });
    const text = renderer.createTextNode({ parent, text: "discarded" });
    if (!(parent instanceof DOMNode) || !(text instanceof DOMNode)) throw new Error("Expected DOM nodes");
    const measure = vi.spyOn(text.div, "getBoundingClientRect");
    expect(fontAdd).toHaveBeenCalledWith("loadingdone", expect.any(Function));

    parent.destroy();
    vi.runAllTimers();

    expect(text.destroyed).toBe(true);
    expect(measure).not.toHaveBeenCalled();
    expect(fontRemove).toHaveBeenCalledWith("loadingdone", fontAdd.mock.calls[0]![1]);
  } finally {
    renderer.destroy();
    vi.useRealTimers();
    if (fontsDescriptor) Object.defineProperty(document, "fonts", fontsDescriptor);
    else Reflect.deleteProperty(document, "fonts");
  }
});

it("stops owned animations and text work without stopping another DOM renderer", async () => {
  vi.useFakeTimers();
  const first = new DOMRendererMain({}, document.createElement("div"));
  const second = new DOMRendererMain({}, document.createElement("div"));
  try {
    const node = first.createNode({ parent: first.root });
    const animation = node.animate({ x: 100 }, { loop: true }).start();
    const stopped = animation.waitUntilStopped();
    const loaded = vi.fn();
    first.createTextNode({ parent: first.root, text: "discarded" }).on("loaded", loaded);
    const stillLoaded = vi.fn();
    second.createTextNode({ parent: second.root, text: "retained" }).on("loaded", stillLoaded);

    const focused = new ElementNode("view");
    focused.lng = second.root;
    focused.rendered = true;
    focused.setFocus();
    await tick();
    const obsolete = new ElementNode("view");
    obsolete.lng = node;
    obsolete.rendered = true;
    obsolete.setFocus();
    first.destroy();
    await tick();
    vi.runAllTimers();

    expect(animation.state).toBe("stopped");
    await stopped;
    expect(loaded).not.toHaveBeenCalled();
    expect(stillLoaded).toHaveBeenCalledTimes(1);
    expect(activeElement()).toBe(focused);
    expect(focusPath()).toEqual([focused]);
  } finally {
    first.destroy();
    second.destroy();
    vi.useRealTimers();
  }
});
