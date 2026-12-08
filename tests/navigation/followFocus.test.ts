// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { activeElement, Config, createRenderer, type ElementNode } from "svelte-tv-native";
import ShelfScene from "./ShelfScene.svelte";

vi.mock("../../src/core/env.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/core/env.js")>(),
  DOM_RENDERING: true,
}));

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const initialConfig = { ...Config };
let scene: ReturnType<typeof createRenderer>;
let container: HTMLDivElement;
let keys: HTMLDivElement;

function find(id: string, node: ElementNode = scene.rootNode): ElementNode | undefined {
  if (node.id === id) return node;
  for (const child of node.children) {
    const found = find(id, child as ElementNode);
    if (found) return found;
  }
}

async function press(key: string) {
  keys.dispatchEvent(new KeyboardEvent("keydown", { key }));
  keys.dispatchEvent(new KeyboardEvent("keyup", { key }));
  await flush();
}

beforeEach(async () => {
  Config.animationsEnabled = false;
  Config.domRendererEnabled = true;
  container = document.createElement("div");
  document.body.append(container);
  scene = createRenderer({ appWidth: 1920, appHeight: 1080 }, container);
  keys = document.createElement("div");
  scene.render(ShelfScene, { keys });
  await flush();
});

afterEach(async () => {
  await scene.destroy();
  container.remove();
  Config.animationsEnabled = initialConfig.animationsEnabled;
  Config.domRendererEnabled = initialConfig.domRendererEnabled;
});

it("selects and scrolls every list on the way to a card focused directly", async () => {
  find("card-5-7")!.setFocus();
  await flush();

  const shelves = find("shelves")!;
  const row = find("row-5")!;
  expect(shelves.selected).toBe(5);
  expect(row.selected).toBe(7);
  expect(shelves.y).toBe(-find("row-5")!.y);
  expect(row.x).toBe(-find("card-5-7")!.x);

  await press("ArrowRight");
  expect(activeElement()?.id).toBe("card-5-8");
  await press("ArrowUp");
  expect(activeElement()?.id).toBe("card-4-0");
});

it("keeps a grid cell focused directly instead of returning to the grid's last cell", async () => {
  find("cell-9")!.setFocus();
  await flush();
  expect(activeElement()?.id).toBe("cell-9");

  await press("ArrowRight");
  expect(activeElement()?.id).toBe("cell-10");
});
