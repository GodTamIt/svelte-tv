// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Config, createRenderer, type ElementNode } from "svelte-tv-native";
import { clearKeepAlive, createMemoryRouter, KeepAliveRoute } from "svelte-tv-native/primitives/router";
import FadePage from "./FadePage.svelte";
import MemoryScene from "./MemoryScene.svelte";
import PortalPage from "./PortalPage.svelte";

vi.mock("../../src/core/env.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/core/env.js")>(),
  DOM_RENDERING: true,
}));

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const initialConfig = { ...Config };
let scene: ReturnType<typeof createRenderer>;

function hidden(node: ElementNode | undefined) {
  for (; node; node = node.parent) if (node.hidden || node.alpha === 0) return true;
  return false;
}

beforeEach(() => {
  Config.animationsEnabled = false;
  Config.domRendererEnabled = true;
  scene = createRenderer({ appWidth: 1920, appHeight: 1080 }, document.createElement("div"));
});

afterEach(async () => {
  await scene.destroy();
  clearKeepAlive();
  Config.animationsEnabled = initialConfig.animationsEnabled;
  Config.domRendererEnabled = initialConfig.domRendererEnabled;
});

it("hides a portal's content with the kept-alive page it belongs to", async () => {
  const router = createMemoryRouter("/a");
  scene.render(MemoryScene, {
    keys: document.createElement("div"),
    router,
    routes: [KeepAliveRoute({ path: "/a", component: PortalPage }), { path: "/b", component: FadePage }],
  });
  await flush();
  const overlay = () => scene.rootNode.searchChildrenById("overlay") as ElementNode;
  expect(hidden(overlay())).toBe(false);

  router.navigate("/b");
  await flush();
  expect(hidden(overlay())).toBe(true);

  router.navigate(-1);
  await flush();
  expect(hidden(overlay())).toBe(false);
});
