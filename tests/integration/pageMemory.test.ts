// SPDX-License-Identifier: BSD-2-Clause
// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { activeElement, Config, createRenderer, type ElementNode } from "svelte-tv";
import { createMemoryRouter, type Router } from "svelte-tv/primitives/router";
import MemoryScene from "./MemoryScene.svelte";
import ShelfPage, { load, settings } from "./ShelfPage.svelte";
import VirtualPage from "./VirtualPage.svelte";

vi.mock("../../src/core/env.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/core/env.js")>(),
  DOM_RENDERING: true,
}));

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const initialConfig = { ...Config };
let scene: ReturnType<typeof createRenderer>;
let keys: HTMLDivElement;
let router: Router;

function find(id: string, node: ElementNode = scene.rootNode): ElementNode | undefined {
  if (node.id === id) return node;
  for (const child of node.children) {
    const found = find(id, child as ElementNode);
    if (found) return found;
  }
}

async function press(...names: string[]) {
  for (const key of names) {
    keys.dispatchEvent(new KeyboardEvent("keydown", { key }));
    keys.dispatchEvent(new KeyboardEvent("keyup", { key }));
    await flush();
  }
}

async function go(to: string | number) {
  router.navigate(to);
  await flush();
  await flush();
}

beforeEach(async () => {
  Config.animationsEnabled = false;
  Config.domRendererEnabled = true;
  settings.eager = true;
  scene = createRenderer({ appWidth: 1920, appHeight: 1080 }, document.createElement("div"));
  keys = document.createElement("div");
  router = createMemoryRouter("/home");
  scene.render(MemoryScene, {
    keys,
    router,
    routes: [
      { path: "/home", component: ShelfPage },
      { path: "/detail", component: ShelfPage },
      { path: "/list", component: VirtualPage },
    ],
  });
  await flush();
});

afterEach(async () => {
  await scene.destroy();
  Config.animationsEnabled = initialConfig.animationsEnabled;
  Config.domRendererEnabled = initialConfig.domRendererEnabled;
});

it("returns a rebuilt page to the card and scroll offsets it was left at", async () => {
  find("/home:card-5-7")!.setFocus();
  await flush();
  await press("ArrowDown", "ArrowRight", "ArrowRight");
  expect(activeElement()?.id).toBe("/home:card-6-2");
  const column = find("/home:shelves")!.y;
  const row = find("/home:row-6")!.x;

  await go("/detail");
  expect(find("/home:shelves")).toBeUndefined();
  await go(-1);

  expect(activeElement()?.id).toBe("/home:card-6-2");
  expect(find("/home:shelves")!.y).toBe(column);
  expect(find("/home:row-6")!.x).toBe(row);
  expect(row).toBeLessThan(0);
  await press("ArrowLeft");
  expect(activeElement()?.id).toBe("/home:card-6-1");
});

it("waits for late data before returning focus, unless the viewer moves first", async () => {
  find("/home:card-5-7")!.setFocus();
  await flush();
  settings.eager = false;

  await go("/detail");
  load("/detail");
  await flush();
  await go(-1);
  expect(find("/home:card-5-7")).toBeUndefined();
  load("/home");
  await flush();
  await flush();
  expect(activeElement()?.id).toBe("/home:card-5-7");

  await go("/detail");
  load("/detail");
  await flush();
  await go(-1);
  await press("ArrowDown");
  load("/home");
  await flush();
  await flush();
  expect(activeElement()?.id).not.toBe("/home:card-5-7");
});

it("starts a page reached anew at its top", async () => {
  find("/home:card-5-7")!.setFocus();
  await flush();
  await go("/detail");
  await go("/home");
  expect(activeElement()?.id).toBe("/home:card-0-0");
});

it("returns a virtual list to the item it was left at, outside its first window", async () => {
  await go("/list");
  for (let i = 0; i < 40; i++) await press("ArrowRight");
  expect(activeElement()?.id).toBe("/list:item-40");

  await go("/detail");
  await go(-1);
  await flush();
  expect(activeElement()?.id).toBe("/list:item-40");
  await press("ArrowRight");
  expect(activeElement()?.id).toBe("/list:item-41");
});
