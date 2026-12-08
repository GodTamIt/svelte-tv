// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { activeElement, Config, createRenderer, focusPath, type ElementNode, type NavigableElement, type OnSelectedChanged } from "svelte-tv-native";
import RowScene from "./RowScene.svelte";

vi.mock("../../src/core/env.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/core/env.js")>(),
  DOM_RENDERING: true,
}));

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const initialConfig = { ...Config };
const id = () => activeElement()?.id;
let scene: ReturnType<typeof createRenderer>;
let container: HTMLDivElement;
let keys: HTMLDivElement;
let row: NavigableElement;

beforeEach(() => {
  Config.animationsEnabled = false;
  Config.domRendererEnabled = true;
  container = document.createElement("div");
  document.body.append(container);
  scene = createRenderer({ appWidth: 1920, appHeight: 1080 }, container);
  keys = document.createElement("div");
});

afterEach(async () => {
  await scene?.destroy();
  container?.remove();
  Config.animationsEnabled = initialConfig.animationsEnabled;
  Config.domRendererEnabled = initialConfig.domRendererEnabled;
});

async function mount(props: { wrap?: boolean; mouse?: boolean; onSelectedChanged?: OnSelectedChanged } = {}) {
  const app = scene.render(RowScene, {
    keys,
    ref: (element: ElementNode) => { row = element as NavigableElement; },
    ...props,
  });
  await flush();
  return app;
}

async function press(...names: string[]) {
  for (const key of names) {
    keys.dispatchEvent(new KeyboardEvent("keydown", { key }));
    keys.dispatchEvent(new KeyboardEvent("keyup", { key }));
    await flush();
  }
}

it("hands focus to the rebuilt item when the focused one is destroyed", async () => {
  const app = await mount();
  await press("ArrowRight", "ArrowRight");
  expect(id()).toBe("item-2");

  app.refetch();
  await flush();
  await flush();
  expect(id()).toBe("item-102");
  expect(focusPath()[1]).toBe(row);

  await press("ArrowRight");
  expect(id()).toBe("item-103");
});

it("scrolls back to the start when a row wraps from its last item", async () => {
  await mount({ wrap: true });
  for (let i = 0; i < 9; i++) await press("ArrowRight");
  expect(id()).toBe("item-9");
  expect(row.x).toBeLessThan(0);

  await press("ArrowRight");
  expect(id()).toBe("item-0");
  expect(row.x).toBe(0);
});

it("tells the row when the pointer selects an item", async () => {
  const onSelectedChanged = vi.fn<OnSelectedChanged>();
  await mount({ mouse: true, onSelectedChanged });
  window.dispatchEvent(new MouseEvent("mousemove", { clientX: 1650, clientY: 50 }));
  await flush();
  await flush();
  expect(id()).toBe("item-5");
  expect(row.selected).toBe(5);
  expect(onSelectedChanged).toHaveBeenLastCalledWith(5, row, activeElement(), 0);
});

it("focuses and clicks using the active scene's logical pixel ratio", async () => {
  await scene.destroy();
  scene = createRenderer({ deviceLogicalPixelRatio: 0.5 }, container);
  await mount({ mouse: true });
  row.scroll = "none";

  const position = { clientX: 375, clientY: 25 };
  window.dispatchEvent(new MouseEvent("mousemove", position));
  await flush();
  await flush();
  expect(id()).toBe("item-2");

  const item = activeElement()!;
  const onMouseClick = vi.fn();
  item.onMouseClick = onMouseClick;
  const click = new MouseEvent("click", position);
  window.dispatchEvent(click);
  expect(onMouseClick).toHaveBeenCalledExactlyOnceWith(click, item);

  await scene.destroy();
  scene = createRenderer({}, container);
  await mount({ mouse: true });
  window.dispatchEvent(new MouseEvent("mousemove", position));
  await flush();
  await flush();
  expect(id()).toBe("item-1");
});
