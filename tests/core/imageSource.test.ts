// SPDX-License-Identifier: BSD-2-Clause
// @vitest-environment jsdom

import { flushSync } from "svelte";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Config } from "../../src/core/config.js";
import { DOMNode } from "../../src/core/dom-renderer/domRenderer.js";
import { createRenderer } from "../../src/mount.js";
import Scene from "./imageSourceScene.svelte";

vi.mock("../../src/core/env.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/core/env.js")>(),
  DOM_RENDERING: true,
}));

let scene: ReturnType<typeof createRenderer>;
let host: HTMLElement;
let originalDomRendererEnabled: boolean;

beforeEach(() => {
  originalDomRendererEnabled = Config.domRendererEnabled;
  Config.domRendererEnabled = true;
  host = document.body.appendChild(document.createElement("div"));
  scene = createRenderer({}, host);
});

afterEach(async () => {
  await scene?.destroy();
  Config.domRendererEnabled = originalDomRendererEnabled;
  host.remove();
});

function domNode(id: string) {
  const node = scene.rootNode.searchChildrenById(id)?.lng;
  if (!(node instanceof DOMNode)) throw new Error(`Expected DOM node ${id}`);
  return node;
}

it("clears a scene image when its attribute becomes undefined or its View prop is omitted", () => {
  const app = scene.render(Scene);
  flushSync();

  const nodes = [domNode("native"), domNode("forwarded")];
  for (const node of nodes) expect(node.imgEl?.dataset.rawSrc).toBe("first.png");
  const mask = nodes[1]!.divBg;
  expect(mask?.style.maskImage).toContain("first.png");

  flushSync(() => app.update("second.png"));
  for (const node of nodes) {
    expect(node.imgEl?.dataset.rawSrc).toBe("second.png");
    node.imgEl!.dispatchEvent(new Event("load"));
    expect(node.imgEl!.style.opacity).toBe("1");
  }

  flushSync(() => app.update());
  for (const node of nodes) {
    expect(node.src).toBeNull();
    expect(node.div.querySelector("img")).toBeNull();
    expect(node.lazyImagePendingSrc).toBeNull();
    expect(node.color).toBe(0x00000000);
  }
  expect(mask?.isConnected).toBe(false);

  flushSync(() => app.update("third.png"));
  for (const node of nodes) {
    expect(node.imgEl?.dataset.rawSrc).toBe("third.png");
    expect(node.color).toBe(0xffffffff);
  }
});

it("ignores late image events after clearing and replacing either kind of scene image", () => {
  const loaded = vi.fn();
  const failed = vi.fn();
  const app = scene.render(Scene);
  flushSync();

  const nodes = [domNode("native"), domNode("forwarded")];
  for (const node of nodes) {
    node.on("loaded", loaded);
    node.on("failed", failed);
  }
  const removed = nodes.map((node) => node.imgEl!);
  flushSync(() => app.update());

  for (const img of removed) {
    expect(img.isConnected).toBe(false);
    expect(img.hasAttribute("src")).toBe(false);
    img.dispatchEvent(new Event("load"));
    img.dispatchEvent(new Event("error"));
  }
  expect(loaded).not.toHaveBeenCalled();
  expect(failed).not.toHaveBeenCalled();

  flushSync(() => app.update("replacement.png"));
  for (const img of removed) {
    img.dispatchEvent(new Event("load"));
    img.dispatchEvent(new Event("error"));
  }
  expect(loaded).not.toHaveBeenCalled();
  expect(failed).not.toHaveBeenCalled();

  for (const [index, node] of nodes.entries()) {
    const replacement = node.imgEl!;
    expect(replacement).not.toBe(removed[index]);
    expect(replacement.getAttribute("src")).toBe("replacement.png");
    expect(replacement.style.opacity).toBe("0");
    replacement.dispatchEvent(new Event("load"));
    expect(replacement.style.opacity).toBe("1");
  }
  expect(loaded).toHaveBeenCalledTimes(2);
});

it("detaches image requests in a destroyed subtree without suppressing sibling results", () => {
  const loaded = vi.fn();
  const failed = vi.fn();
  scene.render(Scene);
  flushSync();

  const child = domNode("native");
  const removed = child.imgEl!;
  const sibling = domNode("forwarded");
  const retained = sibling.imgEl!;
  sibling.on("loaded", loaded);
  sibling.on("failed", failed);
  domNode("native-group").destroy();
  const emit = vi.spyOn(child, "emit");

  expect(child.destroyed).toBe(true);
  expect(child.imgEl).toBeUndefined();
  expect(child.lazyImagePendingSrc).toBeNull();
  expect(removed.parentNode).toBeNull();
  expect(removed.hasAttribute("src")).toBe(false);
  removed.dispatchEvent(new Event("load"));
  removed.dispatchEvent(new Event("error"));
  expect(emit).not.toHaveBeenCalled();

  expect(retained.isConnected).toBe(true);
  expect(retained.getAttribute("src")).toBe("first.png");
  retained.dispatchEvent(new Event("load"));
  retained.dispatchEvent(new Event("error"));
  expect(loaded).toHaveBeenCalledTimes(1);
  expect(failed).toHaveBeenCalledTimes(1);
});
