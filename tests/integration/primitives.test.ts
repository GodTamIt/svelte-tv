// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activeElement, Config, createRenderer, setActiveElement, View } from "svelte-tv-native";
import { Announcer, SpeechEngine, stopAnnouncer } from "svelte-tv-native/primitives/announcer";
import { clearKeepAlive, createMemoryRouter, keepAliveElements, keepAliveRouteElements, removeKeepAlive, storeKeepAlive, type Router } from "svelte-tv-native/primitives/router";
import { ElementNode } from "../../src/core/elementNode.js";
import { focusPath, setFocusPath } from "../../src/core/focusManager.js";
import { scheduleTask } from "../../src/tasks.js";
import AsyncScene from "./AsyncScene.svelte";
import KeepAliveScene from "./KeepAliveScene.svelte";
import PortalScene from "./PortalScene.svelte";
import RouteScene from "./RouteScene.svelte";

vi.mock("../../src/core/env.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/core/env.js")>(),
  DOM_RENDERING: true,
}));

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((accept) => { resolve = accept; });
  return { promise, resolve };
}

const config = { ...Config };
const url = window.location.href;
let scene: ReturnType<typeof createRenderer>;
let container: HTMLDivElement;
let keys: HTMLDivElement;

const find = (id: string) => scene.rootNode.searchChildrenById(id);

beforeEach(() => {
  Config.animationsEnabled = false;
  Config.domRendererEnabled = true;
  container = document.createElement("div");
  document.body.append(container);
  scene = createRenderer({}, container);
  keys = document.createElement("div");
});

afterEach(async () => {
  try {
    await scene.destroy();
  } finally {
    clearKeepAlive();
    setActiveElement(undefined);
    setFocusPath([]);
    window.history.replaceState(null, "", url);
    container.remove();
    Config.animationsEnabled = config.animationsEnabled;
    Config.domRendererEnabled = config.domRendererEnabled;
  }
});

async function press(key: string) {
  keys.dispatchEvent(new KeyboardEvent("keydown", { key }));
  keys.dispatchEvent(new KeyboardEvent("keyup", { key }));
  await flush();
}

describe("scene composition", () => {
  it("mounts portal content at its target, preserves context, and cleans up on close", async () => {
    const dispose = vi.fn();
    const app = scene.render(PortalScene, { dispose });
    await flush();

    const first = find("overlay-a")?.searchChildrenById("overlay-content");
    expect(first).toBeDefined();
    expect(first?.width).toBe(200);
    app.resize();
    await flush();
    expect(find("overlay-content")).toBe(first);
    expect(first?.width).toBe(320);

    app.move("overlay-b");
    await flush();
    expect(find("overlay-a")?.searchChildrenById("overlay-content")).toBeUndefined();
    expect(find("overlay-b")?.searchChildrenById("overlay-content")).toBe(first);
    expect((find("overlay-b")?.lng as { div?: HTMLElement }).div?.contains(
      (first?.lng as { div?: HTMLElement }).div ?? null,
    )).toBe(true);
    expect(dispose).not.toHaveBeenCalled();

    app.close();
    await flush();
    expect(find("overlay-content")).toBeUndefined();
    expect(first?.destroyed).toBe(true);
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("retains a KeepAlive subtree when its original parent is destroyed", async () => {
    const dispose = vi.fn();
    const app = scene.render(KeepAliveScene, { dispose });
    await flush();
    const content = find("overlay-content");
    const origin = find("cache-origin");
    expect(origin?.searchChildrenById("overlay-content")).toBe(content);
    expect(content).toBeDefined();

    app.show(false);
    await flush();
    expect(origin?.destroyed).toBe(true);
    expect(content?.destroyed).toBe(false);
    expect(dispose).not.toHaveBeenCalled();

    app.show(true);
    await flush();
    expect(find("overlay-content")).toBe(content);
    expect(content?.destroyed).toBe(false);
    expect(content?.parent?.lng.parent).toBe(content?.parent?.parent?.lng);
    removeKeepAlive("standalone");
    await flush();
    expect(find("overlay-content")).toBeUndefined();
    expect(content?.destroyed).toBe(true);
    expect(dispose).toHaveBeenCalledOnce();
  });

  it.each(["active", "disabled", "unmounted"])("disposes %s KeepAlive content before releasing the scene backend", async (state) => {
    const root = scene.rootNode;
    const dispose = vi.fn(() => root.destroyed);
    const app = scene.render(KeepAliveScene, { dispose });
    await flush();
    const first = find("overlay-content");
    expect(first).toBeDefined();

    if (state === "disabled") app.setActive(false);
    if (state === "unmounted") app.show(false);
    await flush();
    expect(keepAliveElements.has("standalone")).toBe(true);
    expect(first?.destroyed).toBe(false);
    if (state !== "active") expect(first?.parent?.parent).toBe(root);
    expect(dispose).not.toHaveBeenCalled();

    await scene.destroy();
    expect(dispose).toHaveBeenCalledOnce();
    expect(dispose).toHaveReturnedWith(false);
    expect(keepAliveElements.has("standalone")).toBe(false);
    expect(first?.destroyed).toBe(true);

    scene = createRenderer({}, container);
    const disposeNext = vi.fn();
    scene.render(KeepAliveScene, { dispose: disposeNext });
    await flush();
    const next = find("overlay-content");
    expect(next).toBeDefined();
    expect(next).not.toBe(first);
    expect(next?.destroyed).toBe(false);
    expect(container.contains((next?.lng as { div: HTMLElement }).div)).toBe(true);
    expect(dispose).toHaveBeenCalledOnce();
    expect(disposeNext).not.toHaveBeenCalled();
  });

  it("disposes an adopted cache entry without clearing entries the scene never used", async () => {
    const node = new ElementNode("view");
    const dispose = vi.fn(() => node.destroy());
    const unused = vi.fn();
    storeKeepAlive({ id: "standalone", node, dispose });
    storeKeepAlive({ id: "unused", dispose: unused });
    scene.render(KeepAliveScene, { dispose: vi.fn() });
    await flush();
    expect(node.parent?.parent).toBe(find("cache-origin"));

    await scene.destroy();
    expect(dispose).toHaveBeenCalledOnce();
    expect(keepAliveElements.has("standalone")).toBe(false);
    expect(keepAliveElements.has("unused")).toBe(true);
    expect(unused).not.toHaveBeenCalled();
  });

  it("does not run tasks queued during teardown in the next scene", async () => {
    const stale = vi.fn();
    const dispose = vi.fn(() => { scheduleTask(stale); });
    scene.render(PortalScene, { dispose });
    await flush();

    vi.useFakeTimers();
    try {
      await scene.destroy();
      expect(dispose).toHaveBeenCalledOnce();

      scene = createRenderer({}, container);
      const current = vi.fn();
      scheduleTask(current);
      await vi.advanceTimersByTimeAsync(2 * (Config.taskDelay ?? 50));
      expect(current).toHaveBeenCalledOnce();
      expect(stale).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves suspense after a pending child is removed and ignores its late result", async () => {
    const first = deferred<{ default: typeof View }>();
    const second = deferred<{ default: typeof View }>();
    const loadFirst = vi.fn(() => first.promise);
    const app = scene.render(AsyncScene, { first: loadFirst, second: () => second.promise });
    await flush();
    expect(activeElement()?.id).toBe("pending");
    expect(find("dashboard")?.parent?.skipFocus).toBe(true);

    first.resolve({ default: View });
    await flush();
    expect(find("first")).toBeDefined();
    expect(activeElement()?.id).toBe("pending");

    app.discardSecond();
    await flush();
    expect(find("pending")).toBeUndefined();
    expect(find("dashboard")?.parent?.skipFocus).toBe(false);
    expect(activeElement()?.id).toBe("first");
    second.resolve({ default: View });
    await flush();
    expect(find("second")).toBeUndefined();

    app.show(false);
    await flush();
    app.show(true);
    await flush();
    expect(find("first")).toBeDefined();
    expect(find("pending")).toBeUndefined();
    expect(loadFirst).toHaveBeenCalledOnce();
  });
});

it("keeps the previous ARIA label until the replacement speech series completes", async () => {
  vi.stubGlobal("SpeechSynthesisUtterance", undefined);
  vi.stubGlobal("speechSynthesis", undefined);
  const previous = deferred<string>();
  const next = deferred<string>();
  const currentLabel = () => document.querySelector("#aria-parent span")?.getAttribute("aria-label");
  try {
    await SpeechEngine("Ready", true).series;
    const abandoned = SpeechEngine(["Abandoned", previous.promise], true);
    await flush();
    const replacement = SpeechEngine(["Loading", next.promise], true);
    await flush();

    previous.resolve("Stale result");
    await abandoned.series;
    expect(currentLabel()).toBe("Ready");

    next.resolve("Complete");
    await replacement.series;
    expect(Array.from(document.querySelectorAll("#aria-parent span"), (span) => span.getAttribute("aria-label")))
      .toEqual(["Loading", "Complete"]);
  } finally {
    previous.resolve("");
    next.resolve("");
    await flush();
    document.getElementById("aria-parent")?.remove();
    vi.unstubAllGlobals();
  }
});

it("continues speaking after an empty utterance", async () => {
  class Utterance {
    lang = "en-US";
    constructor(public text = "") {}
  }
  vi.stubGlobal("SpeechSynthesisUtterance", Utterance);
  try {
    await SpeechEngine([new SpeechSynthesisUtterance(""), "Next title"], true).series;
    const spans = document.querySelectorAll("#aria-parent span");
    expect(Array.from(spans, (span) => span.getAttribute("aria-label"))).toEqual(["Next title"]);
  } finally {
    document.getElementById("aria-parent")?.remove();
    vi.unstubAllGlobals();
  }
});

describe("route lifecycle", () => {
  it("retains route state, params and focused child across navigation, then disposes the cache", async () => {
    const router = createMemoryRouter("/titles/first");
    const app = scene.render(RouteScene, { router, keys });
    await flush();
    expect(activeElement()?.id).toBe("/titles/first/block");
    const title = find("/titles/first");
    await press("ArrowRight");
    await press("Enter");
    const selected = activeElement();
    expect(selected?.id).toBe("/titles/first/open");
    expect(title?.data).toMatchObject({ opened: 1 });

    expect(router.navigate("/titles/second")).toBe(true);
    await flush();
    expect(title?.data).toMatchObject({ path: "/titles/second", item: "second", alive: true });
    expect(router.navigate("/settings")).toBe(true);
    await flush();
    const settings = find("/settings");
    expect(activeElement()?.id).toBe("/settings/block");
    expect(title?.data).toMatchObject({ path: "/titles/second", item: "second", alive: false });

    expect(router.navigate(-1)).toBe(true);
    await flush();
    expect(activeElement()).toBe(selected);
    expect(find("/titles/first")).toBe(title);
    expect(title?.data).toMatchObject({ opened: 1, alive: true });
    expect(settings?.destroyed).toBe(true);

    app.close();
    await flush();
    expect(find("/titles/first")).toBeUndefined();
    expect(title?.destroyed).toBe(true);
    expect(activeElement()?.id).toBeUndefined();
    expect(focusPath()).toHaveLength(0);
    expect(scene.rootNode.states.has(Config.focusStateKey)).toBe(false);
  });

  it("waits for a route cache removed by its outlet and reports a disposal rejection", async () => {
    const root = scene.rootNode;
    scene.render(RouteScene, { router: createMemoryRouter("/titles/first"), keys });
    await flush();

    const entry = [...keepAliveRouteElements.values()].find(({ routeId }) => routeId === "/titles/:item");
    if (!entry?.dispose) throw new Error("Expected a retained title route");
    const dispose = entry.dispose;
    const finish = deferred<void>();
    const error = new Error("route disposal failed");
    entry.dispose = async () => {
      await dispose();
      await finish.promise;
      throw error;
    };

    const result = scene.destroy().then(() => undefined, (reason: unknown) => reason);
    try {
      await flush();
      expect(keepAliveRouteElements.has(entry.id)).toBe(false);
      expect(root.destroyed).toBe(false);
    } finally {
      finish.resolve();
      await result;
      scene = createRenderer({}, container);
    }
    expect(await result).toBe(error);
    expect(root.destroyed).toBe(true);
  });

  it("removes route guards and hash listeners when the router unmounts, and keyboard listeners when the app unmounts", async () => {
    window.history.replaceState(null, "", "#/settings");
    let router: Router | undefined;
    const removeKeys = vi.spyOn(keys, "removeEventListener");
    const app = scene.render(RouteScene, { keys, ready: (value) => { router = value; } });
    await flush();
    expect(activeElement()?.id).toBe("/settings/block");
    await press("Enter");
    expect(router?.navigate("/titles/first")).toBe(false);

    app.close();
    await flush();
    expect(router?.navigate("/titles/first")).toBe(true);
    window.history.replaceState(null, "", "#/settings");
    window.dispatchEvent(new Event("hashchange"));
    window.dispatchEvent(new Event("popstate"));
    expect(router?.location().pathname).toBe("/titles/first");

    await scene.destroy();
    expect(removeKeys.mock.calls.map(([type]) => type)).toEqual(["keydown", "keyup"]);
  });
});

it("goes on speaking after an engine never reports a notification's end", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const spoken: string[] = [];
  vi.stubGlobal("SpeechSynthesisUtterance", class { lang = "en-US"; constructor(public text = "") {} });
  vi.stubGlobal("speechSynthesis", { speak: (utterance: { text: string }) => spoken.push(utterance.text), cancel() {}, getVoices: () => [] });
  try {
    Announcer.speak("Saved", { notification: true });
    await vi.advanceTimersByTimeAsync(10_000);
    Announcer.speak("Next title");
    await vi.advanceTimersByTimeAsync(0);
    expect(spoken).toEqual(["Saved", "Next title"]);
  } finally {
    stopAnnouncer();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
