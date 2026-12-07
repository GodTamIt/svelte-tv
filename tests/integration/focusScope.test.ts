// SPDX-License-Identifier: BSD-2-Clause
// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import { activeElement } from "../../src/core/activeElement.js";
import { Config } from "../../src/core/config.js";
import { focusPath, isFocusAllowed, setActiveElementCore } from "../../src/core/focusManager.js";
import { createRenderer } from "../../src/mount.js";
import FocusScopeScene from "./FocusScopeScene.svelte";

vi.mock("../../src/core/env.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/core/env.js")>(),
  DOM_RENDERING: true,
}));

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const initialConfig = { ...Config };
let scene: ReturnType<typeof createRenderer>;
let log: ReturnType<typeof vi.fn<(event: string) => void>>;
const node = (id: string) => scene.rootNode.searchChildrenById(id)!;
const focused = () => activeElement()?.id;

function key(type: "keydown" | "keyup", name: string, keyCode = 0, repeat = false) {
  const event = new KeyboardEvent(type, { key: name, keyCode, repeat, cancelable: true });
  document.dispatchEvent(event);
  return event.defaultPrevented;
}

beforeEach(() => {
  Config.animationsEnabled = false;
  Config.domRendererEnabled = true;
  Config.preventDefaultOnHandledKeys = false;
  scene = createRenderer({ appWidth: 500, appHeight: 300 }, document.createElement("div"));
  log = vi.fn();
});

afterEach(async () => {
  await scene.destroy();
  Config.domRendererEnabled = initialConfig.domRendererEnabled;
  Config.animationsEnabled = initialConfig.animationsEnabled;
  Config.preventDefaultOnHandledKeys = initialConfig.preventDefaultOnHandledKeys;
});

it("dispatches only inside the top portal scope and consumes a held Back through release", async () => {
  const app = scene.render(FocusScopeScene, { log });
  await flush();
  expect(focused()).toBe("opener");
  app.open();
  await flush();
  expect(focused()).toBe("outer-auto");
  app.nest();
  await flush();
  expect(focused()).toBe("inner-auto");

  expect(key("keydown", "ArrowLeft")).toBe(true);
  expect(log.mock.calls.flat()).toEqual(["inner capture", "inner bubble"]);
  log.mockClear();
  app.claimBack(true);
  flushSync();
  expect(key("keydown", "BrowserBack")).toBe(true);
  expect(key("keyup", "BrowserBack")).toBe(true);
  expect(log.mock.calls.flat()).toEqual(["inner capture", "child back"]);
  expect(focused()).toBe("inner-auto");
  log.mockClear();
  app.claimBack(false);
  flushSync();

  expect(key("keydown", "GoBack", 461)).toBe(true);
  await flush();
  expect(focused()).toBe("outer-auto");
  expect(key("keydown", "GoBack", 461, true)).toBe(true);
  expect(key("keyup", "Unidentified", 461)).toBe(true);
  expect(log.mock.calls.flat()).toEqual(["inner capture", "inner bubble", "inner dismiss"]);
  log.mockClear();

  expect(key("keydown", "Escape", 27)).toBe(true);
  await flush();
  expect(focused()).toBe("opener");
  expect(key("keydown", "Escape", 27, true)).toBe(true);
  expect(key("keyup", "Escape", 27)).toBe(true);
  expect(log.mock.calls.flat()).toEqual(["outer capture", "outer bubble", "outer dismiss"]);
  expect(key("keydown", "BrowserBack")).toBe(false);
});

it("contains deferred and direct focus, falls back to the root, and restores without the opener", async () => {
  const app = scene.render(FocusScopeScene, { log });
  await flush();
  flushSync(() => app.open(true));
  await flush();
  expect(focused()).toBe("initial");
  expect(isFocusAllowed(node("initial"))).toBe(true);
  expect(isFocusAllowed(node("fallback"))).toBe(false);

  setActiveElementCore(node("fallback"));
  node("fallback").setFocus();
  app.reveal();
  await flush();
  expect(focused()).toBe("initial");
  app.removeContent();
  app.removeOpener();
  await flush();
  expect(focused()).toBe("outer");

  expect(key("keydown", "Escape")).toBe(true);
  await flush();
  expect(focused()).toBe("fallback");
  expect(isFocusAllowed(node("late"))).toBe(true);
});

it("releases nested scopes on hide or removal and leaves no focus behind at teardown", async () => {
  const app = scene.render(FocusScopeScene, { log });
  await flush();
  app.open();
  await flush();
  app.nest();
  await flush();
  expect(focused()).toBe("inner-auto");

  app.show(false);
  await flush();
  expect(focused()).toBe("opener");
  expect(isFocusAllowed(node("opener"))).toBe(true);
  app.show(true);
  await flush();
  expect(focused()).toBe("inner");

  app.close();
  await flush();
  expect(focused()).toBe("opener");
  app.open();
  await flush();
  expect(focused()).toBe("inner-auto");
  await scene.destroy();
  expect(activeElement()).toBeUndefined();
  expect(focusPath()).toEqual([]);
});

it("does not send held keys across scopes opened or closed by a handler", async () => {
  const app = scene.render(FocusScopeScene, { log });
  await flush();
  key("keydown", "Enter", 13);
  await flush();
  expect(focused()).toBe("outer-auto");
  expect(log.mock.calls.flat()).toEqual(["background capture"]);
  log.mockClear();
  expect(key("keydown", "Enter", 13, true)).toBe(true);
  expect(key("keyup", "Enter", 13)).toBe(true);
  expect(log).not.toHaveBeenCalled();

  app.nest();
  app.claimBack(true, true);
  await flush();
  expect(key("keydown", "GoBack", 461)).toBe(true);
  await flush();
  expect(focused()).toBe("outer-auto");
  expect(key("keydown", "Unidentified", 461, true)).toBe(true);
  expect(key("keyup", "Unidentified", 461)).toBe(true);
  expect(log.mock.calls.flat()).toEqual(["inner capture", "child back"]);
});

it("settles a scope opened by a focus callback and restores the node that opened it", async () => {
  const app = scene.render(FocusScopeScene, { log });
  await flush();
  app.openNestedOnFocus();
  await flush();
  expect(focused()).toBe("inner-auto");
  expect(log.mock.calls.flat()).not.toContain("inner root focus");

  key("keydown", "Escape", 27);
  await flush();
  expect(focused()).toBe("outer-auto");
});

it("does not click through the scope into a containing background control", async () => {
  const app = scene.render(FocusScopeScene, { log, pointer: true });
  await flush();
  app.open();
  await flush();
  expect(focused()).toBe("outer-auto");
  const send = (type: string, x: number) => window.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: 10 }));
  send("mousemove", 25);
  await flush();
  send("click", 25);
  expect(focused()).toBe("outer-auto");
  expect(log).not.toHaveBeenCalled();

  send("click", 175);
  expect(log.mock.calls.flat()).toEqual(["scope click"]);
});
