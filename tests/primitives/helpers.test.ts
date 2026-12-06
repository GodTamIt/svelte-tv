// SPDX-License-Identifier: BSD-2-Clause
// @vitest-environment jsdom

import { afterEach, expect, it, vi } from "vitest";
import { Announcer, SpeechEngine, stopAnnouncer } from "../../src/primitives/announcer.js";
import { ElementNode } from "../../src/core/elementNode.js";
import { cacheBust, cacheBustableUrl } from "../../src/primitives/lazy.js";
import { createHashRouter, createMemoryRouter, hashParser, matchRoute, resolveRoute, type RouteDefinition } from "../../src/primitives/routerState.js";

afterEach(() => {
  stopAnnouncer();
  Announcer.aria = false;
  document.getElementById("aria-parent")?.remove();
  vi.useRealTimers();
});

it("handles memory history state, blocked navigation, and forward history truncation", () => {
  const router = createMemoryRouter("/home");
  expect(router.navigate("/player/42?mode=tv#credits", { state: "player" })).toBe(true);
  const stop = router.beforeLeave(() => false);
  expect(router.navigate(-1)).toBe(false);
  expect(router.location()).toMatchObject({ pathname: "/player/42", query: { mode: "tv" }, hash: "#credits", state: "player" });
  stop();
  expect(router.navigate(-1)).toBe(true);
  router.navigate("/search");
  expect(router.navigate(1)).toBe(false);
  expect(router.location().pathname).toBe("/search");
});

it("reads a doubled leading slash as a path, not a host", () => {
  const router = createMemoryRouter("/");
  expect(router.navigate("//titles/42")).toBe(true);
  expect(router.location().pathname).toBe("/titles/42");
  expect(router.href("//search?q=a")).toBe("/search?q=a");
});

it("falls back to memory history on a window without browser history", () => {
  // What NativeScript's canvas polyfill installs.
  const router = createHashRouter({ location: {} } as unknown as Window);
  expect(router.navigate("/titles/42")).toBe(true);
  expect(router.location().pathname).toBe("/titles/42");
  expect(router.navigate(-1)).toBe(true);
  expect(router.location().pathname).toBe("/");
});

it("refuses Back from the first entry and doesn't repeat the current one", () => {
  window.history.replaceState(null, "", "#/home");
  const hash = createHashRouter(window);
  const memory = createMemoryRouter("/home");
  try {
    for (const router of [hash, memory]) {
      expect(router.navigate(-1)).toBe(false);
      router.navigate("/titles/1");
      const key = router.location().key;
      router.navigate("/titles/1");
      expect(router.location().key).toBe(key);
      expect(router.navigate(-1)).toBe(true);
    }
  } finally {
    hash.destroy();
  }
});

it("consumes hash changes and can update history without a browser reload", () => {
  window.history.replaceState(null, "", "#/home");
  const router = createHashRouter(window);
  try {
    expect(router.location().pathname).toBe("/home");
    router.navigate("/player?episode=4", { replace: true, state: 4 });
    expect(window.location.hash).toBe("#/player?episode=4");
    expect(router.location().query.episode).toBe("4");
    window.history.replaceState(null, "", "#/search");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    expect(router.location().pathname).toBe("/search");
    window.history.replaceState(null, "", "#details");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    expect(router.location()).toMatchObject({ pathname: "/search", hash: "#details" });
    expect(hashParser("#details", "#/search")).toBe("/search#details");
  } finally {
    router.destroy();
  }
});

it("restores the active entry on a native Back veto without rewriting history", async () => {
  const { history } = window;
  const originalUrl = window.location.href;
  const originalState = history.state;
  history.replaceState({ section: "home" }, "", "#/home");
  const router = createHashRouter(window);
  try {
    router.navigate("/player", { state: ["episode", 4] });
    router.navigate("/player?episode=4", { replace: true, state: ["episode", 4] });
    router.navigate("/search", { state: 0 });
    const length = history.length;
    const guard = vi.fn(() => false);
    const stop = router.beforeLeave(guard);

    history.back();
    await vi.waitFor(() => {
      expect(guard).toHaveBeenCalledWith(expect.objectContaining({ pathname: "/player", state: ["episode", 4] }));
      expect(window.location.hash).toBe("#/search");
    });
    expect(guard).toHaveBeenCalledOnce();
    expect(router.location()).toMatchObject({ pathname: "/search", state: 0 });
    expect(history.length).toBe(length);
    stop();

    history.go(-2);
    await vi.waitFor(() => expect(router.location()).toMatchObject({ pathname: "/home", state: { section: "home" } }));
    history.forward();
    await vi.waitFor(() => expect(router.location()).toMatchObject({ pathname: "/player", search: "?episode=4", state: ["episode", 4] }));
    history.forward();
    await vi.waitFor(() => expect(router.location()).toMatchObject({ pathname: "/search", state: 0 }));
  } finally {
    router.destroy();
    history.replaceState(originalState, "", originalUrl);
  }
});

it("decodes dynamic route segments and handles unmatched patterns", () => {
  expect(matchRoute("/show/:name/*rest", "/show/blue%20sky/season/one")?.params).toEqual({ name: "blue sky", rest: "season/one" });
  expect(matchRoute("/show/:id", "/show")).toBeUndefined();
  expect(matchRoute("/show/:id?", "/show")?.params).toEqual({});
});

it("does not consume non-trailing optionals ahead of a matching required suffix", () => {
  const pattern = "/:lang?/:country?/titles/:id/*rest";
  expect(matchRoute(pattern, "/titles/titles/42")?.params).toEqual({ id: "titles", rest: "42" });
  expect(matchRoute(pattern, "/sv/titles/42")?.params).toEqual({ lang: "sv", id: "42", rest: "" });
  expect(matchRoute(pattern, "/sv/se/titles/42")?.params).toEqual({ lang: "sv", country: "se", id: "42", rest: "" });
  expect(matchRoute("/titles/:id?/*rest", "/titles/42/credits")?.params).toEqual({ id: "42", rest: "credits" });
});

it("matches a long ambiguous optional route without revisiting failed suffixes", () => {
  const pattern = Array.from({ length: 30 }, (_, index) => `/:p${index}?/x`).join("") + "/end";
  const path = "/x".repeat(45);
  expect(matchRoute(pattern, path + "/other")).toBeUndefined();
  const match = matchRoute(pattern, path + "/end");
  expect(match?.score).toBe(123);
  expect(match?.params).toEqual(Object.fromEntries(Array.from({ length: 15 }, (_, index) => [`p${index + 15}`, "x"])));
});

it("matches relative child routes with inherited, optional, and index segments", () => {
  const component = () => ({});
  const index: RouteDefinition = { path: "", component };
  const detail: RouteDefinition = { path: "titles/:id", component };
  const routes: RouteDefinition[] = [{ path: "/:lang?", component, children: [index, detail] }];
  const router = createMemoryRouter("/sv/titles/42");
  expect(resolveRoute(routes, router.location())).toMatchObject({ route: detail, params: { lang: "sv", id: "42" } });
  router.navigate("/titles/42");
  expect(resolveRoute(routes, router.location())?.params).toEqual({ id: "42" });
  router.navigate("/");
  expect(resolveRoute(routes, router.location())?.route).toBe(index);
});

it("identifies native chunk failures and replaces rather than accumulating retry parameters", () => {
  expect(cacheBustableUrl(new TypeError("Failed to fetch dynamically imported module: https://tv.example/episode.js")))
    .toBe("https://tv.example/episode.js");
  expect(cacheBustableUrl(new Error("Error loading https://tv.example/dependency.js from main.js"))).toBeUndefined();
  expect(cacheBust("https://tv.example/episode.js?chunkRetry=1&x=1", 2)).toBe("https://tv.example/episode.js?chunkRetry=2&x=1");
});

it("debounces focus speech and includes child titles and parent context", async () => {
  vi.useFakeTimers();
  Announcer.aria = true;
  Announcer.setupTimers({ focusDebounce: 100 });
  const child = new ElementNode("view");
  child.title = () => Promise.resolve("Play");
  const parent = new ElementNode("view");
  parent.announceContext = "Episode";
  Announcer.onFocusChange([child, parent]);
  expect(document.querySelector("#aria-parent")).toBeNull();
  await vi.advanceTimersByTimeAsync(100);
  expect(Array.from(document.querySelectorAll("#aria-parent span"), (node) => node.getAttribute("aria-label")))
    .toEqual(["Play", "Episode"]);
});

it("does not let a canceled speech series replace the live region", async () => {
  let resolve!: (text: string) => void;
  const first = SpeechEngine(new Promise<string>((done) => { resolve = done; }), true);
  const second = SpeechEngine("Current", true);
  resolve("Stale");
  await Promise.all([first.series, second.series]);
  expect(document.querySelector("#aria-parent span")?.getAttribute("aria-label")).toBe("Current");
});
