// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activeElement, Config, createRenderer, useFocusManager, type ElementNode, type NavigableElement, type OnSelectedChanged } from "svelte-tv-native";
import { afterLayout } from "../../src/core/elementNode.js";
import VirtualScene from "./VirtualScene.svelte";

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
let node: NavigableElement;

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

async function mount(
  kind: "row" | "column" | "grid",
  options: { wrap?: boolean; keyed?: boolean; initial?: number; onEndReached?: () => void; onSelectedChanged?: OnSelectedChanged } = {},
) {
  const app = scene.render(VirtualScene, {
    kind,
    keys,
    ref: (element: ElementNode) => { node = element as NavigableElement; },
    ...options,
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

const mountedIds = () => node.children.map((child) => child.id);

describe("virtual navigation", () => {
  it.each(["row", "column", "grid"] as const)("keeps a keyed %s on the same descendant across reorders", async (kind) => {
    const app = await mount(kind, { keyed: true, initial: 2 });
    const item = node.children[node.selected]!;
    const descendant = item.children[1] as ElementNode;
    descendant.setFocus();
    await flush();
    expect(id()).toBe("alt-2");

    const items = Array.from({ length: 20 }, (_, index) => index);
    [items[2], items[4]] = [items[4]!, items[2]!];
    app.setItems(items);
    await flush();
    expect([id(), node.cursor]).toEqual(["alt-2", 4]);
    expect(activeElement()).toBe(descendant);
    expect(node.children[node.selected]).toBe(item);
    expect(mountedIds()).not.toContain("cell-17");

    const moved = items.slice();
    [moved[4], moved[17]] = [moved[17]!, moved[4]!];
    app.setItems(moved);
    await flush();
    expect([id(), node.cursor]).toEqual(["alt-2", 17]);
    expect(activeElement()).toBe(descendant);
    expect(node.children[node.selected]).toBe(item);
    expect(node.children.length).toBeLessThanOrEqual(kind === "grid" ? 12 : 6);

    await press(kind === "column" ? "ArrowDown" : "ArrowRight");
    expect([id(), node.cursor]).toEqual(["leaf-18", 18]);
  });

  it.each(["row", "grid"] as const)("waits for a keyed %s jump to mount its target despite a queued scene pass", async (kind) => {
    const onSelectedChanged = vi.fn<OnSelectedChanged>();
    await mount(kind, { keyed: true, onSelectedChanged });
    const staleLeaf = node.children[1]!.children[0] as ElementNode;
    staleLeaf.onFocus = vi.fn();
    onSelectedChanged.mockClear();
    expect(mountedIds()).not.toContain("cell-15");
    afterLayout(() => {});
    node.scrollToIndex(15);
    await flush();
    expect([id(), node.cursor, node.children[node.selected]?.id]).toEqual(["leaf-15", 15, "cell-15"]);
    expect(staleLeaf.onFocus).not.toHaveBeenCalled();
    if (kind === "grid") {
      expect(new Set(onSelectedChanged.mock.calls.map(([, , child]) => child.id))).toEqual(new Set(["cell-15"]));
    }
  });

  it.each(["row", "grid"] as const)("follows the focused %s item rather than a no-focus scroll cursor on refresh", async (kind) => {
    const app = await mount(kind, { keyed: true, initial: 2, wrap: true });
    const item = node.children[node.selected]!;
    const descendant = item.children[1] as ElementNode;
    descendant.setFocus();
    await flush();
    node.scrollToIndex(3, { noFocus: true });
    await flush();
    expect([id(), node.cursor]).toEqual(["alt-2", 3]);

    const moved = Array.from({ length: 20 }, (_, index) => index);
    [moved[2], moved[17]] = [moved[17]!, moved[2]!];
    app.setItems(moved);
    await flush();
    expect([id(), node.cursor]).toEqual(["alt-2", 17]);
    expect(activeElement()).toBe(descendant);
    expect(node.children[node.selected]).toBe(item);
  });

  it.each(["row", "column", "grid"] as const)("clamps a removed key in a %s and honors a new selection", async (kind) => {
    const app = await mount(kind, { keyed: true, initial: 8 });
    expect(id()).toBe("leaf-8");
    app.setItems([10, 11, 12]);
    await flush();
    expect([id(), node.cursor]).toEqual(["leaf-12", 2]);

    app.setItems([12, 11, 10]);
    app.select(1);
    await flush();
    expect([id(), node.cursor]).toEqual(["leaf-11", 1]);
  });

  it("reuses the same slot rather than following the item without getKey", async () => {
    const app = await mount("row", { initial: 2 });
    const slot = activeElement();
    app.setItems(Array.from({ length: 20 }, (_, index) => 19 - index));
    await flush();
    expect([id(), node.cursor, activeElement()?.data?.item]).toEqual(["cell-2", 2, 17]);
    expect(activeElement()).toBe(slot);
  });

  it("keeps the focused row item mounted and shifts by the unscaled slot", async () => {
    const onSelectedChanged = vi.fn<OnSelectedChanged>();
    await mount("row", { onSelectedChanged });
    expect([id(), node.selected, node.cursor, node.x]).toEqual(["cell-0", 0, 0, 50]);
    expect(mountedIds()).toEqual(["cell-0", "cell-1", "cell-2", "cell-3", "cell-4", "cell-5"]);
    const overlapping = node.children[2];

    await press("ArrowRight", "ArrowRight");
    expect([id(), node.selected, node.cursor, node.x]).toEqual(["cell-2", 1, 2, -180]);
    expect(mountedIds()).toEqual(["cell-1", "cell-2", "cell-3", "cell-4", "cell-5", "cell-6"]);
    expect(node.children[1]).toBe(overlapping);
    expect(onSelectedChanged).toHaveBeenLastCalledWith(2, node, overlapping, 1);
  });

  it("keeps the focused row slot in place when cells grow", async () => {
    const app = await mount("row");
    await press("ArrowRight", "ArrowRight");

    app.resizeCells(400);
    await flush();
    node.updateLayout();
    expect(node.children[node.selected]!.x).toBe(430);
    const previousX = node.x + node.children[node.selected]!.x;

    await press("ArrowRight");
    expect([id(), node.cursor, node.x + node.children[node.selected]!.x]).toEqual(["cell-3", 3, previousX]);
  });

  it("wraps across data boundaries and supports scrolling without moving focus", async () => {
    await mount("row", { wrap: true });
    expect(mountedIds()[0]).toBe("cell-19");
    await press("ArrowLeft");
    expect([id(), node.selected, node.cursor]).toEqual(["cell-19", 1, 19]);
    node.scrollToIndex(18, { noFocus: true });
    await flush();
    expect([id(), node.cursor]).toEqual(["cell-19", 18]);
  });

  it("uses Up and Down for a column and clamps the cursor on shrink", async () => {
    const app = await mount("column", { initial: 8 });
    expect([id(), node.selected, node.cursor, node.y]).toEqual(["cell-8", 1, 8, -90]);
    await press("ArrowRight", "ArrowDown");
    expect([id(), node.cursor]).toEqual(["cell-9", 9]);
    app.setCount(3);
    await flush();
    expect([id(), node.selected, node.cursor]).toEqual(["cell-2", 2, 2]);
  });

  it("moves by grid rows and keeps selection intact when the last row lacks a cell", async () => {
    await mount("grid", { initial: 14 });
    expect([id(), node.selected, node.cursor, node.y]).toEqual(["cell-14", 5, 14, -60]);
    await press("ArrowDown", "ArrowDown");
    expect([id(), node.selected, node.cursor, node.y]).toEqual(["cell-17", 5, 17, -60]);
    await press("ArrowUp");
    expect([id(), node.selected, node.cursor]).toEqual(["cell-14", 5, 14]);
  });

  it("moves left for a custom horizontal grid alias", async () => {
    await mount("grid", { initial: 14 });
    const remote = document.createElement("div");
    const stop = useFocusManager({ Left: "RemoteLeft" }, remote);
    try {
      remote.dispatchEvent(new KeyboardEvent("keydown", { key: "RemoteLeft" }));
      await flush();
      expect([id(), node.cursor]).toEqual(["cell-13", 13]);
      await press("ArrowRight");
      expect([id(), node.cursor]).toEqual(["cell-14", 14]);
    } finally {
      stop();
    }
  });

  it("keeps grid focus on available items while a selection is pending", async () => {
    const onEndReached = vi.fn();
    const app = await mount("grid", { initial: 14, onEndReached });
    node.scrollToIndex(25);
    await flush();
    expect([id(), node.cursor]).toEqual(["cell-14", 14]);
    expect(onEndReached).toHaveBeenCalledTimes(1);

    app.setCount(2);
    await flush();
    expect(mountedIds()).toEqual(["cell-0", "cell-1"]);
    expect([id(), node.selected, node.cursor, node.y]).toEqual(["cell-1", 1, 1, 40]);

    app.setCount(5);
    await flush();
    expect(mountedIds()).toEqual(["cell-0", "cell-1", "cell-2", "cell-3", "cell-4"]);
    expect([id(), node.cursor]).toEqual(["cell-1", 1]);
    expect(onEndReached).toHaveBeenCalledTimes(1);

    app.setCount(30);
    await flush();
    expect([id(), node.selected, node.cursor, node.y]).toEqual(["cell-25", 4, 25, -60]);
    expect(onEndReached).toHaveBeenCalledTimes(1);
  });

  it("applies a pending grid selection after more items arrive", async () => {
    const onEndReached = vi.fn();
    const app = await mount("grid", { onEndReached });
    app.select(25);
    await flush();
    expect(onEndReached).toHaveBeenCalledTimes(1);
    expect([id(), node.cursor]).toEqual(["cell-0", 0]);

    app.setCount(30);
    await flush();
    expect([id(), node.selected, node.cursor, node.y]).toEqual(["cell-25", 4, 25, -60]);
    app.select(1);
    await flush();
    expect([id(), node.cursor, node.y]).toEqual(["cell-1", 1, 40]);
  });

  it("keeps the cursor when a page arrives under an unchanged selection", async () => {
    const row = await mount("row", { initial: 0 });
    await press("ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight");
    expect([id(), node.cursor]).toEqual(["cell-5", 5]);
    row.setCount(30);
    await flush();
    expect([id(), node.cursor]).toEqual(["cell-5", 5]);
    await scene.destroy();
    container.remove();

    container = document.createElement("div");
    document.body.append(container);
    scene = createRenderer({ appWidth: 1920, appHeight: 1080 }, container);
    const grid = await mount("grid", { initial: 0 });
    await press("ArrowDown", "ArrowDown");
    expect([id(), node.cursor]).toEqual(["cell-6", 6]);
    grid.setCount(30);
    await flush();
    expect([id(), node.cursor]).toEqual(["cell-6", 6]);
  });

  it("rebuilds the row window when the selection jumps several slots", async () => {
    await mount("row");
    const hovered = node.children[3] as ElementNode;
    // What useMouse does on hover: focus the slot and report the jump.
    node.selected = 3;
    hovered.setFocus();
    node.onSelectedChanged?.(3, node, hovered, 0);
    await flush();
    expect([id(), node.cursor]).toEqual(["cell-3", 3]);
    expect(node.children[node.selected]).toBe(activeElement());

    await press("ArrowRight");
    expect([id(), node.cursor]).toEqual(["cell-4", 4]);
    const focused = node.children[node.selected]!;
    expect(node.x + focused.x).toBeGreaterThanOrEqual(0);
    expect(node.x + focused.x + focused.width).toBeLessThanOrEqual(1920);
  });
});
