// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { activeElement, Config, createRenderer, type ElementNode } from "svelte-tv-native";
import GridScene from "./GridScene.svelte";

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
let grid: ElementNode;
let app: { append: (count: number) => void };

beforeEach(() => {
  Config.animationsEnabled = false;
  Config.domRendererEnabled = true;
  Config.preventDefaultOnHandledKeys = true;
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
  Config.preventDefaultOnHandledKeys = initialConfig.preventDefaultOnHandledKeys;
});

async function mount(props: { looping?: boolean; selected?: number } = {}) {
  const onSelectedChanged = vi.fn();
  app = scene.render(GridScene, {
    keys,
    ref: (element: ElementNode) => { grid = element; },
    onSelectedChanged,
    ...props,
  });
  await flush();
  onSelectedChanged.mockClear();
  return onSelectedChanged;
}

async function press(key: string) {
  const event = new KeyboardEvent("keydown", { key, cancelable: true });
  keys.dispatchEvent(event);
  keys.dispatchEvent(new KeyboardEvent("keyup", { key }));
  await flush();
  return event.defaultPrevented;
}

it("skips an unfocusable cell in one press without crossing the row boundary", async () => {
  const onSelectedChanged = await mount();
  expect(id()).toBe("cell-0");

  expect(await press("ArrowRight")).toBe(true);
  expect(id()).toBe("cell-2");
  expect(onSelectedChanged).toHaveBeenCalledExactlyOnceWith(2, grid, activeElement());
  onSelectedChanged.mockClear();

  expect(await press("ArrowRight")).toBe(false);
  expect(id()).toBe("cell-2");
  expect(onSelectedChanged).not.toHaveBeenCalled();
});

it("leaves selection and scroll intact when the rest of the column is blocked", async () => {
  const onSelectedChanged = await mount({ selected: 2 });
  expect([id(), grid.y]).toEqual(["cell-2", 0]);

  expect(await press("ArrowDown")).toBe(false);
  expect([id(), grid.y]).toEqual(["cell-2", 0]);
  expect(onSelectedChanged).not.toHaveBeenCalled();

  expect(await press("ArrowLeft")).toBe(true);
  expect([id(), grid.y]).toEqual(["cell-0", 0]);
  expect(await press("ArrowDown")).toBe(true);
  expect([id(), grid.y]).toEqual(["cell-8", -200]);
});

it("loops within each row or column without selecting the current cell again", async () => {
  const onSelectedChanged = await mount({ looping: true, selected: 7 });
  expect([id(), grid.y]).toEqual(["cell-7", -100]);

  expect(await press("ArrowDown")).toBe(false);
  expect([id(), grid.y]).toEqual(["cell-7", -100]);
  expect(onSelectedChanged).not.toHaveBeenCalled();
  expect(await press("ArrowLeft")).toBe(true);
  expect(id()).toBe("cell-5");

  expect(await press("ArrowUp")).toBe(true);
  expect(id()).toBe("cell-9");
  expect(await press("ArrowDown")).toBe(true);
  expect(id()).toBe("cell-5");
  expect(await press("ArrowLeft")).toBe(true);
  expect(id()).toBe("cell-7");
});

it("keeps the viewer's cell when a page arrives under an unchanged selected prop", async () => {
  await mount({ selected: 0 });
  await press("ArrowRight");
  expect(id()).toBe("cell-2");

  app.append(4);
  await flush();
  expect(id()).toBe("cell-2");
});
