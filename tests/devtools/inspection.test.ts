// SPDX-License-Identifier: BSD-2-Clause

import * as v from "vitest";
import { setActiveElement } from "../../src/core/activeElement.js";
import { Config } from "../../src/core/config.js";
import { ElementNode } from "../../src/core/elementNode.js";
import {
  focusPath,
  setActiveElementCore,
  setFocusPath,
  useFocusManager,
  type KeyEventTarget,
} from "../../src/core/focusManager.js";
import { TextNode } from "../../src/core/nodeTypes.js";
import { getFocusDiagnostics, snapshotScene } from "../../src/devtools/index.js";

v.afterEach(() => {
  setActiveElement(undefined);
  setFocusPath([]);
});

v.test("snapshots the ordered scene without content, renderer references or custom props", () => {
  const root = new ElementNode("view");
  const text = new ElementNode("text");
  const child = new ElementNode("view");
  root.id = "page";
  root.componentName = "Menu";
  root.componentLocation = "Menu.svelte:5:1";
  root.x = 12;
  root.y = 0;
  root.width = 100;
  root.height = Infinity;
  root.alpha = 0;
  root.zIndex = 2;
  root.src = "secret-url";
  root.data = { secret: "secret-data", root };
  root.custom = root;
  root.rendered = true;
  text.text = "secret-text";
  text.insertChild(new TextNode("secret-fragment"));
  root.insertChild(text);
  root.insertChild(child);
  child.children.push(root);

  const snapshot = snapshotScene(root);
  v.expect(snapshot).toMatchObject({
    kind: "view",
    id: "page",
    componentName: "Menu",
    componentLocation: "Menu.svelte:5:1",
    rendered: true,
    alpha: 0,
    zIndex: 2,
    bounds: { x: 12, y: 0, width: 100, height: null },
    children: [
      { kind: "text", children: [{ kind: "text-fragment" }] },
      { kind: "view", children: [] },
    ],
  });
  const json = JSON.stringify(snapshot);
  v.expect(json).not.toContain("secret-");
  v.expect(JSON.parse(json)).toEqual(snapshot);
  v.expect(child._states).toBeUndefined();
});

v.test("reports active focus separately from the dispatch path and does not invoke forwarding", () => {
  const root = new ElementNode("view");
  const child = new ElementNode("view");
  root.id = "menu";
  child.id = "item";
  child.selected = 0;
  child.forwardFocus = 0;
  const handler = v.vi.fn();
  root.forwardFocus = handler;
  root.insertChild(child);
  setActiveElementCore(child);

  const diagnostics = getFocusDiagnostics();
  v.expect(diagnostics.active).toMatchObject({
    id: "item", selected: 0, forwardFocus: 0,
  });
  v.expect(diagnostics.path).toMatchObject([
    { id: "item", states: [Config.focusStateKey] },
    { id: "menu", forwardFocus: "handler" },
  ]);
  v.expect(snapshotScene(root)).toMatchObject({
    active: false, inFocusPath: true,
    children: [{ active: true, inFocusPath: true }],
  });
  v.expect(handler).not.toHaveBeenCalled();
  setActiveElement(undefined);
  v.expect(getFocusDiagnostics().active).toBeNull();
  v.expect(focusPath()).toEqual([child, root]);
  child.states.add("$custom");
  v.expect(diagnostics.active?.states).not.toContain("$custom");
});

v.test("copies logged focus changes without exposing the raw keyboard input", () => {
  const start = new ElementNode("view");
  const end = new ElementNode("view");
  start.id = "start";
  end.id = "end";
  setActiveElementCore(start);
  const prevHistoryDebug = Config.focusHistoryDebug;
  Config.focusHistoryDebug = 1;
  const consoleTable = v.vi.spyOn(console, "table").mockImplementation(() => {});
  const listeners = new Map<
    string,
    Parameters<KeyEventTarget["addEventListener"]>[1]
  >();
  const dispose = useFocusManager(undefined, {
    addEventListener: (type, listener) => {
      listeners.set(type, listener);
    },
    removeEventListener: (type) => {
      listeners.delete(type);
    },
  });
  start.onRight = () => {
    setActiveElementCore(end);
    return true;
  };

  try {
    listeners.get("keydown")?.({ key: "ArrowRight", keyCode: 39, repeat: false });
    const diagnostics = getFocusDiagnostics();
    v.expect(diagnostics.history.slice(-1)).toMatchObject([
      {
        timestamp: v.expect.any(Number),
        mappedKey: "Right",
        prev: { id: "start" },
        next: { id: "end" },
      },
    ]);
    v.expect(JSON.stringify(diagnostics)).not.toContain("ArrowRight");
    end.id = "changed";
    v.expect(diagnostics.history.slice(-1)[0]?.next.id).toBe("end");
  } finally {
    dispose();
    consoleTable.mockRestore();
    Config.focusHistoryDebug = prevHistoryDebug;
  }
});
