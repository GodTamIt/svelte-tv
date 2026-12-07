// SPDX-License-Identifier: BSD-2-Clause
// @vitest-environment jsdom

import { flushSync, tick } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import { activeElement } from "../../src/core/activeElement.js";
import { Config } from "../../src/core/config.js";
import type { ElementNode } from "../../src/core/elementNode.js";
import { createRenderer } from "../../src/mount.js";
import { createSceneAccessibility, type SceneAccessibility, type SceneSemantics } from "../../src/primitives/accessibility.svelte.js";
import Scene from "./RemoteTextEntryScene.svelte";

vi.mock("../../src/core/env.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/core/env.js")>(),
  DOM_RENDERING: true,
}));

const config = { ...Config };
let scene: ReturnType<typeof createRenderer> | undefined;
let mirror: HTMLElement | undefined;
let accessibility: SceneAccessibility | undefined;

async function setup(options: { value: string; mode?: "text" | "numeric"; masked?: boolean; maxLength?: number }) {
  Config.domRendererEnabled = true;
  Config.animationsEnabled = false;
  Config.preventDefaultOnHandledKeys = true;
  scene = createRenderer({}, document.createElement("div"));
  mirror = document.body.appendChild(document.createElement("div"));
  const adapter = accessibility = createSceneAccessibility(mirror);
  const descriptions = new Map<ElementNode, () => SceneSemantics>();
  const keys = document.createElement("div");
  const submit = vi.fn(), cancel = vi.fn(), back = vi.fn();
  const { cover, setMode } = scene.render(Scene, {
    keys, ...options, onSubmit: submit, onCancel: cancel, onBack: back,
    accessibility: {
      destroy: adapter.destroy,
      describe(read) {
        return (node) => {
          descriptions.set(node, read);
          const detach = adapter.describe(read)(node);
          return () => { descriptions.delete(node); detach?.(); };
        };
      },
    },
  });
  flushSync();
  await tick();

  async function key(type: "keydown" | "keyup", name: string, repeat = false,
    options?: KeyboardEventInit, target: HTMLElement = keys) {
    const event = new KeyboardEvent(type, { key: name, repeat, cancelable: true, bubbles: true, ...options });
    flushSync(() => target.dispatchEvent(event));
    await tick();
    return event.defaultPrevented;
  }

  async function press(name: string, options?: KeyboardEventInit, target?: HTMLElement) {
    const handled = await key("keydown", name, false, options, target);
    await key("keyup", name, false, options, target);
    return handled;
  }

  async function focus(label: string) {
    const match = Array.from(descriptions).find(([, read]) => read().label === label);
    expect(match, label).toBeDefined();
    flushSync(() => match![0].setFocus());
    await tick();
  }

  function focused() {
    return descriptions.get(activeElement()!)?.();
  }

  function preview() {
    const match = Array.from(descriptions).find(([, read]) => read().role === "textbox");
    expect(match).toBeDefined();
    return match!;
  }

  return { key, keys, press, focus, focused, preview, submit, cancel, back, cover, setMode };
}

afterEach(async () => {
  await scene?.destroy();
  accessibility?.destroy();
  mirror?.remove();
  Object.assign(Config, config);
});

it("edits with the D-pad and caret, retaining focus and exposing toggle state across layers", async () => {
  const app = await setup({ value: "ae" });
  await app.key("keydown", "Enter");
  expect(app.focused()?.label).toBe("q");
  await app.key("keydown", "Enter", true);
  await app.key("keyup", "Enter");
  expect(app.preview()[1]()).toMatchObject({ value: "ae" });
  expect(await app.press("ArrowLeft")).toBe(true);
  expect(app.focused()?.label).toBe("q");
  for (let i = 0; i < 3; i++) await app.press("ArrowDown");
  expect(app.focused()?.label).toBe("Shift");
  await app.press("Enter");
  expect(app.focused()).toMatchObject({ label: "Shift", pressed: true });
  await app.press("ArrowUp");
  expect(app.focused()?.label).toBe("Uppercase Z");
  await app.key("keydown", "Enter");
  await app.key("keydown", "Enter", true);
  await app.key("keyup", "Enter");
  expect(app.preview()[1]()).toMatchObject({ value: "aeZ" });

  await app.press("ArrowDown");
  await app.press("ArrowRight");
  const toggle = activeElement();
  await app.press("Enter");
  expect(activeElement()).toBe(toggle);
  expect(app.focused()).toMatchObject({ label: "Symbols", pressed: true });
  expect(mirror?.querySelector('[aria-label="Symbols"]')?.getAttribute("aria-pressed")).toBe("true");
  await app.focus("Question mark");
  await app.press("Enter");
  await app.focus("Caret left");
  await app.press("Enter");
  await app.focus("Delete");
  await app.press("Enter");
  await app.focus("Slash");
  await app.press("Enter");
  await app.focus("Done");
  await app.key("keydown", "Enter");
  await app.key("keydown", "Enter", true);
  await app.key("keyup", "Enter");
  expect(app.submit).toHaveBeenCalledExactlyOnceWith("ae/?");
  expect(app.cancel).not.toHaveBeenCalled();
  expect(activeElement()?.id).toBe("remote-entry-opener");
});

it("does not paint or describe a masked PIN, preserves leading zeros, and honors the limit", async () => {
  const app = await setup({ value: "00", mode: "numeric", masked: true, maxLength: 3 });
  await app.press("Enter");
  expect(app.focused()?.label).toBe("1");
  await app.press("ArrowDown");
  await app.press("ArrowDown");
  expect(app.focused()?.label).toBe("7");
  await app.press("Enter");
  await app.press("Enter");
  const [readout, describe] = app.preview();
  expect(describe()).toEqual({ role: "textbox", label: "Entry", masked: true, value: undefined });
  expect(readout.children.map((node) => node._type)).toEqual(["element", "element", "element", "element"]);
  const input = mirror?.querySelector("input");
  expect(input?.readOnly).toBe(true);
  expect(input?.value).toBe("");
  expect(mirror?.querySelector('[role="status"]')?.textContent).toBe("Character limit reached");
  expect(mirror?.querySelector('button[aria-label="7"]')).toHaveProperty("disabled", true);
  await app.focus("Done");
  await app.press("Enter");
  expect(app.submit).toHaveBeenCalledExactlyOnceWith("007");
});

it("discards on Back or Cancel and starts a fresh draft on the next open", async () => {
  const app = await setup({ value: "A😀" });
  await app.press("Enter");
  await app.focus("Delete");
  await app.press("Enter");
  expect(app.preview()[1]()).toMatchObject({ value: "A" });
  expect(await app.press("Backspace")).toBe(true);
  expect(app.cancel).toHaveBeenCalledTimes(1);
  expect(app.back).not.toHaveBeenCalled();
  expect(activeElement()?.id).toBe("remote-entry-opener");
  await app.press("Enter");
  expect(app.preview()[1]()).toMatchObject({ value: "A😀" });
  mirror?.querySelector<HTMLButtonElement>('button[aria-label="Cancel"]')?.click();
  flushSync();
  expect(app.cancel).toHaveBeenCalledTimes(2);
  expect(app.submit).not.toHaveBeenCalled();
});

it("keeps the D-pad usable when changing modes removes the focused key", async () => {
  const app = await setup({ value: "0" });
  await app.press("Enter");
  await app.focus("Space");
  flushSync(() => app.setMode("numeric"));
  await tick();
  await app.press("ArrowRight");
  expect(app.focused()?.label).toBe("2");
  await app.press("Enter");
  expect(app.preview()[1]()).toMatchObject({ value: "02" });
});

it("does not coerce an invalid numeric seed and allows repairing it before submission", async () => {
  const app = await setup({ value: "0x1", mode: "numeric" });
  await app.press("Enter");
  await app.focus("Done");
  await app.press("Enter");
  expect(app.preview()[1]()).toMatchObject({ value: "0x1" });
  expect(app.submit).not.toHaveBeenCalled();
  await app.focus("Caret left");
  await app.press("Enter");
  await app.focus("Delete");
  await app.press("Enter");
  await app.focus("Done");
  await app.press("Enter");
  expect(app.submit).toHaveBeenCalledExactlyOnceWith("01");
});

it("edits at the caret and submits with Enter after hardware typing", async () => {
  const app = await setup({ value: "ae" });
  await app.press("Enter");
  await app.focus("Caret left");
  await app.press("Enter");
  await app.press("B", { shiftKey: true });
  expect(app.preview()[1]()).toMatchObject({ value: "aBe" });
  await app.press("Backspace", { code: "Backspace" });
  expect(app.preview()[1]()).toMatchObject({ value: "ae" });
  await app.press("😀");
  expect(app.preview()[1]()).toMatchObject({ value: "a😀e" });
  await app.press("Delete");
  expect(app.preview()[1]()).toMatchObject({ value: "ae" });
  await app.press(" ");
  expect(app.preview()[1]()).toMatchObject({ value: "a e" });
  await app.press("Enter");
  expect(app.submit).toHaveBeenCalledExactlyOnceWith("a e");
  expect(app.cancel).not.toHaveBeenCalled();
});

it("applies numeric, masked, and length rules to hardware typing", async () => {
  const app = await setup({ value: "0", mode: "numeric", masked: true, maxLength: 2 });
  await app.press("Enter");
  await app.press("a");
  await app.press("7");
  await app.press("8");
  expect(app.preview()[1]()).toMatchObject({ masked: true, value: undefined });
  expect(mirror?.querySelector("input")?.value).toBe("");
  await app.press("Enter");
  expect(app.submit).toHaveBeenCalledExactlyOnceWith("07");
});

it("ignores shortcut chords and native editor keys and returns to OK after a direction", async () => {
  const app = await setup({ value: "" });
  await app.press("Enter");
  await app.press("x", { ctrlKey: true });
  await app.press("y", { altKey: true });
  await app.press("z", { metaKey: true });
  const field = app.keys.appendChild(document.createElement("textarea"));
  const editable = app.keys.appendChild(document.createElement("div"));
  editable.setAttribute("contenteditable", "true");
  await app.press("f", {}, field);
  await app.press("g", {}, editable.appendChild(document.createElement("span")));
  expect(app.preview()[1]()).toMatchObject({ value: "" });

  await app.press("a");
  await app.press("Enter", {}, field);
  await app.press("Enter", { ctrlKey: true });
  expect(app.preview()[1]()).toMatchObject({ value: "a" });
  await app.press("ArrowRight");
  expect(app.focused()?.label).toBe("w");
  await app.press("Enter");
  expect(app.preview()[1]()).toMatchObject({ value: "aw" });
  expect(app.submit).not.toHaveBeenCalled();
});

it("edits only in the active focus scope and still cancels with TV Back", async () => {
  const app = await setup({ value: "a" });
  await app.press("Enter");
  flushSync(() => app.cover());
  await tick();
  expect(activeElement()?.id).toBe("remote-entry-cover");
  await app.press("b");
  expect(app.preview()[1]()).toMatchObject({ value: "a" });
  await app.press("GoBack");
  await app.press("c");
  expect(app.preview()[1]()).toMatchObject({ value: "ac" });
  await app.press("Backspace");
  expect(app.cancel).toHaveBeenCalledTimes(1);
  expect(app.submit).not.toHaveBeenCalled();
  expect(app.back).not.toHaveBeenCalled();
});
