// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { activeElement, Config, createRenderer, type ElementNode } from "svelte-tv-native";
import RecoveryScene from "./RecoveryScene.svelte";

vi.mock("../../src/core/env.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/core/env.js")>(),
  DOM_RENDERING: true,
}));

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const initialConfig = { ...Config };
const id = () => activeElement()?.id;
let scene: ReturnType<typeof createRenderer>;
let keys: HTMLDivElement;

async function press(...names: string[]) {
  for (const key of names) {
    keys.dispatchEvent(new KeyboardEvent("keydown", { key }));
    keys.dispatchEvent(new KeyboardEvent("keyup", { key }));
    await flush();
  }
}

beforeEach(() => {
  Config.animationsEnabled = false;
  Config.domRendererEnabled = true;
  scene = createRenderer({ appWidth: 1920, appHeight: 1080 }, document.createElement("div"));
  keys = document.createElement("div");
});

afterEach(async () => {
  await scene.destroy();
  Config.animationsEnabled = initialConfig.animationsEnabled;
  Config.domRendererEnabled = initialConfig.domRendererEnabled;
});

it("keeps focus and layout working after an onDestroy throws", async () => {
  const errors: unknown[] = [];
  const report = (error: unknown) => { errors.push(error); };
  process.on("uncaughtException", report);
  try {
    const app = scene.render(RecoveryScene, { keys, onDestroy: () => { throw new Error("teardown failed"); } });
    await flush();
    app.set([0, 2, 3]);
    await flush();
    await press("ArrowRight", "ArrowRight");
    expect(id()).toBe("item-3");
    expect(errors).toHaveLength(1);
  } finally {
    process.off("uncaughtException", report);
  }
});

it("hands focus on when the focused node is removed while its onDestroy runs", async () => {
  let finish!: () => void;
  const app = scene.render(RecoveryScene, { keys, onDestroy: () => new Promise<void>((resolve) => { finish = resolve; }) });
  await flush();
  await press("ArrowRight");
  expect(id()).toBe("item-1");

  app.set([0, 2, 3]);
  await flush();
  expect(id()).toBe("item-2");
  await press("ArrowRight");
  expect(id()).toBe("item-3");
  finish();
});

it("moves focus out of content that is hidden while it holds focus", async () => {
  const entered: string[] = [];
  const app = scene.render(RecoveryScene, { keys, onEnter: (target: string) => entered.push(target) });
  await flush();
  await press("ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight");
  expect(id()).toBe("optional");

  app.show(false);
  await flush();
  await press("Enter");
  expect(entered).toEqual(["item-3"]);
  expect((activeElement() as ElementNode).id).toBe("item-3");
});

it("moves a row's selection with its focused item as items arrive and go", async () => {
  const app = scene.render(RecoveryScene, { keys });
  await flush();
  await press("ArrowRight", "ArrowRight");
  expect(id()).toBe("item-2");

  app.set([10, 11, 12, 0, 1, 2, 3]);
  await flush();
  await press("ArrowRight");
  expect(id()).toBe("item-3");

  app.set([2, 3]);
  await flush();
  await press("ArrowLeft");
  expect(id()).toBe("item-2");
});
