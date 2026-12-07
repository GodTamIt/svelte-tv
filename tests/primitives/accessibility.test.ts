// SPDX-License-Identifier: BSD-2-Clause
// @vitest-environment jsdom

import { flushSync, tick } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { activeElement } from "../../src/core/activeElement.js";
import { Config } from "../../src/core/config.js";
import { openFocusScope } from "../../src/core/focusManager.js";
import { createRenderer } from "../../src/mount.js";
import { createSceneAccessibility } from "../../src/primitives/accessibility.svelte.js";
import { setTasksEnabled } from "../../src/tasks.js";
import Scene from "./AccessibilityScene.svelte";

vi.mock("../../src/core/env.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/core/env.js")>(),
  DOM_RENDERING: true,
}));

const animationsEnabled = Config.animationsEnabled;
let scene: ReturnType<typeof createRenderer> | undefined;
let accessibility: ReturnType<typeof createSceneAccessibility> | undefined;
let host: HTMLDivElement | undefined;

function setup() {
  Config.domRendererEnabled = true;
  Config.animationsEnabled = false;
  host = document.createElement("div");
  const target = document.createElement("div");
  const nativeInput = document.createElement("input");
  host.append(target, nativeInput);
  document.body.appendChild(host);
  scene = createRenderer({}, document.createElement("div"));
  setTasksEnabled(false);
  accessibility = createSceneAccessibility(target);
  expect(target.childElementCount).toBe(0);
  const activate = vi.fn();
  const modalActivate = vi.fn();
  const sceneActivate = vi.fn();
  const readValue = vi.fn(() => "private value");
  const app = scene.render(Scene, { accessibility, activate, modalActivate, sceneActivate, readValue });
  flushSync();
  return {
    app, target, nativeInput, activate, modalActivate, sceneActivate, readValue,
    button: target.querySelector("button")!,
    textbox: target.querySelector("input")!,
    status: target.querySelector<HTMLElement>('[role="status"]')!,
    buttonNode: scene.rootNode.searchChildrenById("button")!,
    textboxNode: scene.rootNode.searchChildrenById("textbox")!,
    unmirroredNode: scene.rootNode.searchChildrenById("unmirrored")!,
  };
}

afterEach(async () => {
  accessibility?.destroy();
  await scene?.destroy();
  accessibility = scene = undefined;
  host?.remove();
  host = undefined;
  Config.domRendererEnabled = false;
  Config.animationsEnabled = animationsEnabled;
});

describe("scene accessibility", () => {
  it("does not mount on a canvas-only document", () => {
    const { buttonNode } = setup();
    const createElement = vi.fn();
    const parent = { ownerDocument: { defaultView: {}, createElement } } as unknown as HTMLElement;
    const bridge = createSceneAccessibility(parent);
    const read = vi.fn(() => ({ role: "button", label: "Play" }) as const);
    try {
      bridge.describe(read)(buttonNode);
      expect(createElement).not.toHaveBeenCalled();
      expect(read).not.toHaveBeenCalled();
    } finally {
      bridge.destroy();
    }
  });

  it("mirrors native controls and updates their labels, states and announcements", () => {
    const { app, button, textbox, status } = setup();
    expect(button).toMatchObject({ hidden: false, type: "button", disabled: false, tabIndex: 0 });
    expect(button.getAttribute("aria-label")).toBe("Play");
    expect(button.hasAttribute("aria-pressed")).toBe(false);
    expect(textbox).toMatchObject({ type: "text", readOnly: true, tabIndex: -1 });
    expect(textbox.getAttribute("aria-label")).toBe("Code");
    expect(status.getAttribute("aria-label")).toBe("Playback");
    expect(status).toMatchObject({ textContent: "Ready", tabIndex: -1 });

    flushSync(() => app.update("Pause", true, true));
    expect(button.getAttribute("aria-label")).toBe("Pause");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button).toMatchObject({ disabled: true, tabIndex: -1 });
    expect(textbox.tabIndex).toBe(0);
    expect(status.textContent).toBe("Playing");
  });

  it("uses native button clicks without duplicating activation in scene input", async () => {
    const { app, button, buttonNode, activate, sceneActivate } = setup();
    const windowClick = vi.fn();
    window.addEventListener("click", windowClick);
    try {
      button.focus();
      await tick();
      for (const key of ["Enter", " "]) {
        for (const type of ["keydown", "keyup"]) {
          const event = new KeyboardEvent(type, { key, bubbles: true, cancelable: true });
          button.dispatchEvent(event);
          expect(event.defaultPrevented).toBe(false);
        }
      }
      // jsdom doesn't synthesize the browser's default keyboard click.
      expect(activate).not.toHaveBeenCalled();
      button.click();
      expect(activate).toHaveBeenCalledOnce();
      expect(sceneActivate).not.toHaveBeenCalled();
      expect(windowClick).not.toHaveBeenCalled();
      buttonNode.skipFocus = true;
      button.click();
      expect(activate).toHaveBeenCalledOnce();
      buttonNode.skipFocus = false;
      flushSync(() => app.handleActivation(false));
      for (const key of ["Enter", " "]) {
        button.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
        button.dispatchEvent(new KeyboardEvent("keyup", { key, bubbles: true }));
      }
      expect(sceneActivate).toHaveBeenCalledTimes(2);
      flushSync(() => {
        app.handleActivation(true);
        app.update("Play", false, true);
      });
      button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      expect(activate).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener("click", windowClick);
    }
  });

  it("cancels a held native Enter after the opener moves focus into a modal", async () => {
    const { app, target, button, activate, modalActivate, sceneActivate } = setup();
    activate.mockImplementation(() => flushSync(app.openModal));

    function enter(control: HTMLButtonElement, repeat = false) {
      const event = new KeyboardEvent("keydown", { key: "Enter", repeat, bubbles: true, cancelable: true });
      // jsdom doesn't synthesize the default click for Enter.
      if (control.dispatchEvent(event)) control.click();
      return event.defaultPrevented;
    }

    button.focus();
    await tick();
    expect(enter(button)).toBe(false);
    await tick();
    const confirm = target.querySelector<HTMLButtonElement>('[aria-label="Confirm"]')!;
    expect(document.activeElement).toBe(confirm);
    expect(enter(confirm, true)).toBe(true);
    expect(enter(confirm, true)).toBe(true);
    expect(modalActivate).not.toHaveBeenCalled();

    confirm.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
    expect(enter(confirm)).toBe(false);
    expect(modalActivate).toHaveBeenCalledOnce();
    confirm.click();
    expect(modalActivate).toHaveBeenCalledTimes(2);
    expect(activate).toHaveBeenCalledOnce();
    expect(sceneActivate).not.toHaveBeenCalled();
  });

  it("synchronizes focus in both directions and lets the D-pad reach the scene", async () => {
    const { button, textbox, nativeInput, buttonNode, textboxNode, unmirroredNode, sceneActivate } = setup();
    button.focus();
    await tick();
    expect(activeElement()).toBe(buttonNode);

    textboxNode.setFocus();
    await tick();
    expect(document.activeElement).toBe(textbox);
    expect(textbox.tabIndex).toBe(0);
    expect(button.tabIndex).toBe(-1);
    textbox.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(sceneActivate).toHaveBeenCalledOnce();

    unmirroredNode.setFocus();
    await tick();
    expect(document.activeElement).toBe(document.body);

    nativeInput.focus();
    buttonNode.setFocus();
    await tick();
    expect(activeElement()).toBe(buttonNode);
    expect(document.activeElement).toBe(nativeInput);
    expect(button.tabIndex).toBe(0);
  });

  it("mirrors focus when a descriptor is attached to the already focused scene node", async () => {
    const { app, target, buttonNode } = setup();
    flushSync(() => app.describeButton(false));
    buttonNode.setFocus();
    await tick();
    expect(activeElement()).toBe(buttonNode);
    expect(target.querySelector("button")).toBeNull();

    flushSync(() => app.describeButton(true));
    expect(document.activeElement).toBe(target.querySelector("button"));
  });

  it("excludes controls outside the active focus scope", async () => {
    const { button, textbox, status, textboxNode, activate } = setup();
    const close = openFocusScope(textboxNode, {});
    try {
      await tick();
      expect(button.hidden).toBe(true);
      expect(status.hidden).toBe(true);
      expect(textbox.hidden).toBe(false);
      expect(textbox.tabIndex).toBe(0);
      button.click();
      expect(activate).not.toHaveBeenCalled();
    } finally {
      close();
      await tick();
    }
    expect(button.hidden).toBe(false);
    expect(status.hidden).toBe(false);
  });

  it("cycles Tab through eligible modal mirrors without trapping Tab outside the scope", async () => {
    const { app, target, button, nativeInput } = setup();
    function tab(from: HTMLElement, shiftKey = false) {
      const event = new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true });
      from.dispatchEvent(event);
      return event.defaultPrevented;
    }

    button.focus();
    await tick();
    expect(tab(button)).toBe(false);
    nativeInput.focus();
    expect(tab(nativeInput)).toBe(false);

    flushSync(app.openModal);
    await tick();
    const confirm = target.querySelector<HTMLButtonElement>('[aria-label="Confirm"]')!;
    const details = target.querySelector<HTMLInputElement>('[aria-label="Details"]')!;
    const cancel = target.querySelector<HTMLButtonElement>('[aria-label="Cancel"]')!;
    expect(button.hidden).toBe(true);
    expect(document.activeElement).toBe(nativeInput);
    confirm.focus();

    for (const [from, to, id, shift] of [
      [confirm, details, "details", false],
      [details, cancel, "cancel", false],
      [cancel, confirm, "confirm", false],
      [confirm, cancel, "cancel", true],
      [cancel, details, "details", true],
    ] as const) {
      expect(tab(from, shift)).toBe(true);
      await tick();
      expect(document.activeElement).toBe(to);
      expect(to.tabIndex).toBe(0);
      expect(activeElement()).toBe(scene!.rootNode.searchChildrenById(id));
    }
  });

  it("does not write a masked value and clears a previously unmasked value", () => {
    const { app, textbox, target, readValue } = setup();
    expect(readValue).not.toHaveBeenCalled();
    expect(textbox.value).toBe("");
    expect(target.innerHTML).not.toContain("private value");
    flushSync(() => app.mask(false));
    expect(textbox.value).toBe("private value");
    flushSync(() => app.mask(true));
    expect(readValue).toHaveBeenCalledOnce();
    expect(textbox.value).toBe("");
    expect(target.innerHTML).not.toContain("private value");
  });

  it("hides retained controls and removes detached entries and destroyed bridges", async () => {
    const { app, button, textbox, target, activate } = setup();
    flushSync(() => app.hide(true));
    button.click();
    expect(activate).not.toHaveBeenCalled();
    await tick();
    expect(button.hidden).toBe(true);
    expect(textbox.tabIndex).toBe(0);
    flushSync(() => {
      app.hide(false);
      app.update("Resume", false, false);
    });
    await tick();
    expect(button.hidden).toBe(false);

    flushSync(() => app.remove());
    expect(button.isConnected).toBe(false);
    button.click();
    expect(activate).not.toHaveBeenCalled();
    accessibility?.destroy();
    flushSync(() => app.mask(false));
    expect(target.childElementCount).toBe(0);
    expect(textbox.value).toBe("");
  });
});
