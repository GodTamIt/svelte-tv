// SPDX-License-Identifier: BSD-2-Clause
// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Config } from "../../src/core/config.js";
import { activeElement } from "../../src/core/activeElement.js";
import { createRenderer } from "../../src/mount.js";
import { clearKeepAlive, createMemoryRouter, KeepAliveRoute } from "../../src/primitives/index.js";
import LatePage, { reveal } from "./LatePage.svelte";
import LateRouteScene from "./LateRouteScene.svelte";
import LateVisibleScene from "./LateVisibleScene.svelte";

vi.mock("../../src/core/env.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/core/env.js")>(),
  DOM_RENDERING: true,
}));

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const initialConfig = { ...Config };
let scene: ReturnType<typeof createRenderer>;

beforeEach(() => {
  Config.domRendererEnabled = true;
  Config.animationsEnabled = false;
  scene = createRenderer({}, document.createElement("div"));
});

afterEach(async () => {
  clearKeepAlive();
  await scene.destroy();
  Config.domRendererEnabled = initialConfig.domRendererEnabled;
  Config.animationsEnabled = initialConfig.animationsEnabled;
});

it("keeps late autofocus in a hidden route from taking focus, and restores the route's place", async () => {
  const router = createMemoryRouter("/a");
  scene.render(LateRouteScene, {
    router,
    routes: [KeepAliveRoute({ path: "/a", component: LatePage }), { path: "/b", component: LatePage }],
  });
  await flush();
  expect(activeElement()?.id).toBe("/a:first");

  router.navigate("/b");
  await flush();
  expect(activeElement()?.id).toBe("/b:first");
  reveal("/a");
  await flush();
  await flush();
  expect(activeElement()?.id).toBe("/b:first");

  router.navigate(-1);
  await flush();
  await flush();
  expect(activeElement()?.id).toBe("/a:first");
});

it("keeps late autofocus inside a hidden Visible from taking focus", async () => {
  const app = scene.render(LateVisibleScene, {});
  await flush();
  app.show(false);
  await flush();
  expect(activeElement()?.id).toBe("outside");

  app.reveal();
  await flush();
  await flush();
  expect(activeElement()?.id).toBe("outside");

  app.show(true);
  await flush();
  await flush();
  expect(activeElement()?.id).toBe("late");
});
