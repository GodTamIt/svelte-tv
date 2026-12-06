// SPDX-License-Identifier: BSD-2-Clause
// @vitest-environment jsdom

import { flushSync } from "svelte";
import { expect, it, vi } from "vitest";
import { Config } from "../../src/core/config.js";
import type { ElementNode } from "../../src/core/elementNode.js";
import { createRenderer } from "../../src/mount.js";
import Scene from "./intrinsicRef.svelte";

vi.mock("../../src/core/env.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/core/env.js")>(),
  DOM_RENDERING: true,
}));

it("calls intrinsic refs on attachment and replacement, but not on moves or teardown", async () => {
  const domRendererEnabled = Config.domRendererEnabled;
  Config.domRendererEnabled = true;
  const scene = createRenderer({}, document.createElement("div"));
  const initial = vi.fn((node: ElementNode) => {
    expect(node.rendered).toBe(true);
    expect(node.parent?.children).toContain(node);
    expect(node.lng.parent).toBe(node.parent?.lng);
  });
  const replacement = vi.fn<(node: ElementNode) => void>();

  const app = scene.render(Scene, { capture: initial });
  try {
    flushSync();
    const [parent] = scene.rootNode.children as ElementNode[];
    const [view, text] = parent.children as ElementNode[];
    expect([view.id, text.id]).toEqual(["view", "text"]);
    expect(text.text).toBe("caption");
    expect(Object.hasOwn(parent, "_ref")).toBe(false);
    expect(initial).toHaveBeenCalledTimes(2);
    expect(initial).toHaveBeenNthCalledWith(1, view);
    expect(initial).toHaveBeenNthCalledWith(2, text);
    expect(initial.mock.contexts).toEqual([undefined, undefined]);
    expect(app.boundNode()).toBe(text);

    flushSync(() => app.reorder());
    expect(parent.children[0]).toBe(text);
    expect(parent.children[1]).toBe(view);
    expect(initial).toHaveBeenCalledTimes(2);

    flushSync(() => app.setRef(replacement));
    expect(replacement).toHaveBeenCalledTimes(2);
    expect(replacement).toHaveBeenCalledWith(view);
    expect(replacement).toHaveBeenCalledWith(text);

    flushSync(() => app.setRef());
    expect(view.ref).toBeUndefined();
    expect(text.ref).toBeUndefined();
    expect(replacement).toHaveBeenCalledTimes(2);

    flushSync(() => app.setRef(replacement));
    expect(replacement).toHaveBeenCalledTimes(4);
  } finally {
    await scene.destroy();
    Config.domRendererEnabled = domRendererEnabled;
  }

  expect(initial).toHaveBeenCalledTimes(2);
  expect(replacement).toHaveBeenCalledTimes(4);
  expect(app.boundNode()).toBeNull();
});
