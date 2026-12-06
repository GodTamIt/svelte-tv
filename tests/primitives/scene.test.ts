// SPDX-License-Identifier: BSD-2-Clause
// @vitest-environment jsdom

import { flushSync, tick } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Config } from "../../src/core/config.js";
import { activeElement, setActiveElement } from "../../src/core/activeElement.js";
import { setFocusPath } from "../../src/core/focusManager.js";
import { createRenderer } from "../../src/mount.js";
import { clearKeepAlive, createMemoryRouter, KeepAliveRoute, lazy, removeKeepAliveRoute, type RouteDefinition } from "../../src/primitives/index.js";
import { setTasksEnabled } from "../../src/tasks.js";
import Scene from "./PrimitivesScene.svelte";
import Route from "./RouteScene.svelte";
import Layout from "./LayoutScene.svelte";
import LoadedScene from "./LoadedScene.svelte";

vi.mock("../../src/core/env.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/core/env.js")>(),
  DOM_RENDERING: true,
}));

const animationsEnabled = Config.animationsEnabled;
let scene: ReturnType<typeof createRenderer> | undefined;

function setup(routes: RouteDefinition[] = [
  KeepAliveRoute({ path: "/page/:id", component: Route }),
  { path: "/other", component: Route },
]) {
  Config.domRendererEnabled = true;
  Config.animationsEnabled = false;
  scene = createRenderer({}, document.createElement("div"));
  setTasksEnabled(false);
  const router = createMemoryRouter("/page/first");
  let resolve!: (module: { default: typeof LoadedScene }) => void;
  const loading = new Promise<{ default: typeof LoadedScene }>((done) => { resolve = done; });
  const loaded = lazy(() => loading);
  const app = scene.render(Scene, { router, routes, loaded });
  flushSync();
  const find = (id: string) => scene?.rootNode.searchChildrenById(id);
  return { app, find, router, resolve, loaded };
}

afterEach(async () => {
  clearKeepAlive();
  await scene?.destroy();
  scene = undefined;
  Config.domRendererEnabled = false;
  Config.animationsEnabled = animationsEnabled;
  setActiveElement(undefined);
  setFocusPath([]);
  vi.useRealTimers();
});

describe("scene primitives", () => {
  it("moves portal content to its target and reuses visible and cached subtrees", async () => {
    const { app, find } = setup();
    expect(find("retained")).toBeUndefined();
    flushSync(() => app.update(true));
    const retained = find("retained");
    const cached = find("cached-child");
    expect(retained).toBeDefined();
    expect(cached).toBeDefined();
    const content = find("ported");
    expect(content?.parent).toBe(find("target"));
    flushSync(() => app.movePortal("another-target"));
    expect(find("ported")).toBe(content);
    expect(content?.parent).toBe(find("another-target"));
    flushSync(() => app.update(false));
    await tick();
    expect(find("ported")).toBeUndefined();
    expect(retained?.parent?.hidden).toBe(true);
    flushSync(() => app.update(true));
    expect(find("retained")).toBe(retained);
    expect(find("cached-child")).toBe(cached);
  });

  it("waits for renderer idle and lazy imports before displaying content", async () => {
    vi.useFakeTimers();
    const { find, resolve, loaded } = setup();
    expect(find("waiting")).toBeDefined();
    expect(find("loading")).toBeDefined();
    setTasksEnabled(true);
    await vi.advanceTimersByTimeAsync(Config.taskDelay ?? 50);
    flushSync();
    expect(find("idle")).toBeDefined();
    expect(find("waiting")).toBeUndefined();
    resolve({ default: LoadedScene });
    await loaded.preload();
    await tick();
    expect(find("resolved")).toBeDefined();
    expect(find("loading")).toBeUndefined();
  });

  it("renders without waiting for preload and reports rejection after leaving the route", async () => {
    let reject!: (error: Error) => void;
    const loading = new Promise<void>((_, fail) => { reject = fail; });
    const preload = vi.fn(() => loading);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { find, router } = setup([
        { path: "/page/:id", component: Route, preload },
        { path: "/other", component: Route },
      ]);
      expect(preload).toHaveBeenCalledWith(expect.objectContaining({ params: { id: "first" } }));
      expect(find("first")).toBeDefined();
      flushSync(() => router.navigate("/other"));
      const error = new Error("preload rejected");
      reject(error);
      await tick();
      expect(warn).toHaveBeenCalledWith('Route preload failed for "/page/:id":', error);
      expect(find("/other")).toBeDefined();
    } finally {
      warn.mockRestore();
    }
  });

  it("renders the branch and preloads its child when a layout preload throws", () => {
    const error = new Error("preload threw");
    const preload = vi.fn();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { find } = setup([{
        path: "/page", component: Layout,
        preload() { throw error; },
        children: [{ path: ":id", component: Route, preload }],
      }]);
      expect(find("layout")?.searchChildrenById("first")).toBeDefined();
      expect(preload).toHaveBeenCalledWith(expect.objectContaining({ params: { id: "first" } }));
      expect(warn).toHaveBeenCalledWith('Route preload failed for "/page":', error);
    } finally {
      warn.mockRestore();
    }
  });

  it("reuses a route across sibling navigation and updates dynamic params", async () => {
    const { find, router } = setup();
    const first = find("first");
    expect(first).toBeDefined();
    flushSync(() => router.navigate("/other"));
    expect(find("/other")).toBeDefined();
    expect(first?.hidden).toBe(true);
    flushSync(() => router.navigate("/page/second"));
    expect(find("second")).toBe(first);
    expect(first?.hidden).toBe(false);
    expect(find("/other")).toBeUndefined();
  });

  it("keeps a layout across relative child routes and restores a retained child on Back", async () => {
    const { find, router } = setup([{
      path: "/", component: Layout, children: [
        KeepAliveRoute({ id: "page", path: "page/:id", component: Route }),
        { path: "other", component: Route },
      ],
    }]);
    const layout = find("layout");
    const first = layout?.searchChildrenById("first");
    expect(first).toBeDefined();
    expect(layout?.data).toMatchObject({ path: "/page/first", id: "first" });
    await tick();
    const button = first?.getChildById("first:button");
    button?.setFocus();
    await tick();
    expect(activeElement()).toBe(button);

    flushSync(() => router.navigate("/other"));
    expect(find("layout")).toBe(layout);
    const other = layout?.searchChildrenById("/other");
    expect(other).toBeDefined();
    other?.setFocus();
    await tick();
    expect(activeElement()).toBe(other);
    expect(first?.hidden).toBe(true);

    flushSync(() => router.navigate(-1));
    expect(find("layout")).toBe(layout);
    expect(layout?.searchChildrenById("first")).toBe(first);
    expect(first?.hidden).toBe(false);
    await tick();
    expect(activeElement()).toBe(button);

    flushSync(() => router.navigate("/other"));
    removeKeepAliveRoute("page");
    await tick();
    expect(first?.destroyed).toBe(true);
    flushSync(() => router.navigate(-1));
    expect(layout?.searchChildrenById("first")).toBeDefined();
    expect(layout?.searchChildrenById("first")).not.toBe(first);
  });

  it("retains a child after an uncached ancestor is removed from the scene", async () => {
    const { find, router } = setup([
      { path: "/page", component: Layout, children: [KeepAliveRoute({ path: ":id", component: Route })] },
      { path: "/other", component: Route },
    ]);
    const layout = find("layout");
    const first = layout?.searchChildrenById("first");
    expect(first).toBeDefined();

    flushSync(() => router.navigate("/other"));
    await tick();
    expect(layout?.destroyed).toBe(true);
    expect(first?.destroyed).toBe(false);

    flushSync(() => router.navigate(-1));
    expect(find("layout")).not.toBe(layout);
    expect(find("layout")?.searchChildrenById("first")).toBe(first);
  });
});
