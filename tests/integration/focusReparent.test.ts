// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom

import { expect, it, vi } from "vitest";
import { activeElement, Config, createRenderer, focusPath, useFocusManager } from "svelte-tv-native";
import FocusReparentScene from "./focusReparentScene.svelte";

vi.mock("../../src/core/env.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/core/env.js")>(),
  DOM_RENDERING: true,
}));

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

it.each(["block", "flex"] as const)("reconciles focus when a Portal moves between live %s containers", async (display) => {
  const { domRendererEnabled, animationsEnabled } = Config;
  Config.domRendererEnabled = true;
  Config.animationsEnabled = false;
  const container = document.createElement("div");
  document.body.append(container);
  const keys = document.createElement("div");
  const stop = useFocusManager(undefined, keys);
  let scene: ReturnType<typeof createRenderer> | undefined;

  try {
    scene = createRenderer({}, container);
    const { rootNode } = scene;
    const app = scene.render(FocusReparentScene, { display });
    await flush();

    const find = (id: string) => rootNode.searchChildrenById(id)!;
    const [leaf, branch, before, after, shared] = ["leaf", "branch", "before", "after", "shared"].map(find);
    expect(activeElement()).toBe(leaf);
    expect(focusPath().map((node) => node.id)).toEqual([leaf.id, branch.id, before.id, shared.id, rootNode.id]);

    before.onEnter = vi.fn(() => true);
    after.onEnter = vi.fn(() => true);
    before.onBlur = vi.fn();
    after.onFocus = vi.fn();
    before.onFocusChanged = vi.fn();
    after.onFocusChanged = vi.fn();
    const retainedFocusChanged = vi.fn();
    leaf.onFocusChanged = branch.onFocusChanged = shared.onFocusChanged = retainedFocusChanged;
    const press = () => keys.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    press();
    expect(before.onEnter).toHaveBeenCalledOnce();
    expect(after.onEnter).not.toHaveBeenCalled();

    app.move();
    await flush();

    expect(before.destroyed).toBe(false);
    expect(after.destroyed).toBe(false);
    expect(branch.parent).toBe(after);
    expect(activeElement()).toBe(leaf);
    expect(focusPath().map((node) => node.id)).toEqual([leaf.id, branch.id, after.id, shared.id, rootNode.id]);
    expect(before.onBlur).toHaveBeenCalledExactlyOnceWith(leaf, leaf, before);
    expect(after.onFocus).toHaveBeenCalledExactlyOnceWith(leaf, leaf, after);
    expect(before.onFocusChanged).toHaveBeenCalledExactlyOnceWith(false, leaf, leaf, before);
    expect(after.onFocusChanged).toHaveBeenCalledExactlyOnceWith(true, leaf, leaf, after);
    expect(retainedFocusChanged).not.toHaveBeenCalled();
    expect(before.states.has(Config.focusStateKey)).toBe(false);
    expect(after.states.has(Config.focusStateKey)).toBe(true);

    press();
    expect(before.onEnter).toHaveBeenCalledOnce();
    expect(after.onEnter).toHaveBeenCalledExactlyOnceWith(expect.any(KeyboardEvent), after, leaf, "Enter");
  } finally {
    stop();
    try {
      await scene?.destroy();
    } finally {
      container.remove();
      Config.domRendererEnabled = domRendererEnabled;
      Config.animationsEnabled = animationsEnabled;
    }
  }
});
