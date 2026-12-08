// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { activeElement, Config, createRenderer, type ElementNode, type NavigableElement } from "svelte-tv-native";
import { createMemoryRouter, type Router } from "svelte-tv-native/primitives/router";
import { onSceneSettled } from "../../src/core/elementNode.js";
import MemoryScene from "./MemoryScene.svelte";
import ShelfPage, { load, settings } from "./ShelfPage.svelte";
import VirtualPage, { loadItems, virtualSettings } from "./VirtualPage.svelte";

vi.mock("../../src/core/env.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/core/env.js")>(),
  DOM_RENDERING: true,
}));

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const initialConfig = { ...Config };
const { rows, cards } = settings;
const items = virtualSettings.items;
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
  settings.rows = rows;
  settings.cards = cards;
  virtualSettings.keyed = false;
  virtualSettings.items = items;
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

it("returns to a named card when both its shelf and the cards have reordered", async () => {
  find("/home:card-7-10")!.setFocus();
  await flush();
  const oldY = find("/home:shelves")!.y;
  expect(oldY).toBeLessThan(0);
  await go("/detail");
  settings.rows = rows.slice().reverse();
  settings.cards = cards.slice().reverse();
  await go(-1);
  expect(activeElement()?.id).toBe("/home:card-7-10");
  expect(find("/home:shelves")!.y).toBe(0);
  await press("ArrowRight");
  expect(activeElement()?.id).toBe("/home:card-7-9");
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

async function leaveKeyedList(index = 2, cursor = index) {
  virtualSettings.keyed = true;
  await go("/list");
  for (let i = 0; i < index; i++) await press("ArrowRight");
  if (cursor !== index) {
    const row = find("/list:row") as NavigableElement;
    row.scrollToIndex(cursor, { noFocus: true });
    await flush();
    expect(row.cursor).toBe(cursor);
  }
  expect(activeElement()?.id).toBe(`/list:item-${index}`);
  await go("/detail");
}

const movedItems = [...items.filter((item) => item !== 2), 2];

it("returns a rebuilt keyed list to the focused item, not the scroll cursor", async () => {
  await leaveKeyedList(2, 3);
  virtualSettings.items = movedItems;
  await go(-1);
  expect(activeElement()?.id).toBe("/list:item-2");
  expect(find("/list:row")?.cursor).toBe(99);
  await press("ArrowLeft");
  expect(activeElement()?.id).toBe("/list:item-99");
});

it("uses a clamped position when a rebuilt list no longer has its remembered key", async () => {
  await leaveKeyedList(5);
  virtualSettings.items = [100, 101, 102];
  await go(-1);
  expect(activeElement()?.id).toBe("/list:item-102");
});

it("restores a keyed item delivered beyond the initial window by a later batch", async () => {
  await leaveKeyedList();
  virtualSettings.items = [];
  await go(-1);
  loadItems(movedItems.slice(0, 20));
  await flush();
  expect(activeElement()?.id).toBe("/list:item-3");
  loadItems(movedItems);
  await flush();
  expect(activeElement()?.id).toBe("/list:item-2");
  expect(find("/list:row")?.cursor).toBe(99);
});

it("does not resolve the saved key using children from before a queued window shift", async () => {
  let jump: (() => void) | undefined;
  const stop = onSceneSettled(() => {
    const request = jump;
    jump = undefined;
    request?.();
  });
  try {
    await leaveKeyedList(8);
    const withoutKey = items.slice();
    withoutKey[8] = 100;
    virtualSettings.items = withoutKey;
    await go(-1);
    const row = find("/list:row") as NavigableElement;
    expect(activeElement()?.id).toBe("/list:item-100");
    jump = () => {
      row.scrollToIndex(6, { noFocus: true });
      expect(row.children.some((child) => child.id === "/list:item-8")).toBe(false);
    };
    const late = withoutKey.slice();
    late[6] = 8;
    loadItems(late);
    await flush();
    expect(jump).toBeUndefined();
    expect(activeElement()?.id).toBe("/list:item-8");
  } finally {
    stop();
  }
});

it("does not restore a late key after input", async () => {
  await leaveKeyedList();
  virtualSettings.items = movedItems.slice(0, 20);
  await go(-1);
  await press("ArrowRight");
  expect(activeElement()?.id).toBe("/list:item-4");
  loadItems(movedItems);
  await flush();
  expect(activeElement()?.id).toBe("/list:item-4");
});

it("does not restore a late key into another history entry reusing the page", async () => {
  await leaveKeyedList();
  virtualSettings.items = movedItems.slice(0, 20);
  await go(-1);
  const row = find("/list:row");
  expect(activeElement()?.id).toBe("/list:item-3");
  router.navigate("/list?sort=recent", { replace: true });
  await flush();
  expect(find("/list:row")).toBe(row);
  loadItems(movedItems);
  await flush();
  expect(activeElement()?.id).toBe("/list:item-3");
});

it("does not restore a late key after the page is replaced", async () => {
  await leaveKeyedList();
  virtualSettings.items = [];
  await go(-1);
  await go("/detail");
  loadItems(movedItems);
  await flush();
  expect(activeElement()?.id).toBe("/detail:card-0-0");
  expect(find("/list:row")).toBeUndefined();
});
