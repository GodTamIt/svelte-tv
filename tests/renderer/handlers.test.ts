// SPDX-License-Identifier: BSD-2-Clause
// @vitest-environment jsdom

import { flushSync } from "svelte";
import { expect, it, vi } from "vitest";
import { Config } from "../../src/core/config.js";
import type { ElementNode } from "../../src/core/elementNode.js";
import type { KeyHandler } from "../../src/core/focusKeyTypes.js";
import { createRenderer } from "../../src/mount.js";
import Scene from "./handlers.svelte";

vi.mock("../../src/core/env.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/core/env.js")>(),
  DOM_RENDERING: true,
}));

it("keeps handler props on intrinsic scene tags as the values passed", async () => {
  const domRendererEnabled = Config.domRendererEnabled;
  Config.domRendererEnabled = true;
  const scene = createRenderer({}, document.createElement("div"));
  const onEnter = vi.fn<KeyHandler>(() => true);
  const loaded = vi.fn();
  let node!: ElementNode;
  scene.render(Scene, { onEnter, loaded, ref: (element: ElementNode) => { node = element; } });
  try {
    flushSync();
    const event = { key: "Enter" } as KeyboardEvent;
    expect((node.onEnter as KeyHandler).call(node, event, node, node)).toBe(true);
    expect((node.onLeft as KeyHandler).call(node, event, node, node)).toBe(true);
    expect(node.onEvent).toEqual({ loaded });
  } finally {
    await scene.destroy();
    Config.domRendererEnabled = domRendererEnabled;
  }
});
