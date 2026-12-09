// SPDX-License-Identifier: Apache-2.0
//
// A View writes to its node only the props that changed. Copying and comparing
// all of them on every change cost a TV some 65 µs a View.

import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it } from "vitest";
import renderer from "svelte-tv-native/renderer";
import type { ElementNode } from "../../src/core/elementNode.js";
import SceneProps from "./SceneProps.svelte";

type App = { setProbe(value: number): void; setExtra(value: Record<string, unknown>): void };
let cleanup: (() => void) | undefined;
afterEach(() => { cleanup?.(); cleanup = undefined; });

function setup() {
  const target = renderer.createElement("view");
  const app = mount(SceneProps, { target, renderer }) as unknown as App;
  cleanup = () => { void unmount(app); };
  flushSync();
  const node = (target.children as ElementNode[])[0]!;
  const writes: string[] = [];
  const record = node as unknown as Record<string, unknown>;
  for (const key of ["probe", "steady", "spreadProbe", "other"]) {
    let value = record[key];
    Object.defineProperty(node, key, {
      configurable: true,
      get: () => value,
      set: (next) => { writes.push(`${key}=${String(next)}`); value = next; },
    });
  }
  return { app, node: record, writes };
}

it("writes only the prop that changed", () => {
  const { app, node, writes } = setup();
  expect(node.probe).toBe(1);
  flushSync(() => app.setProbe(2));
  expect(writes).toEqual(["probe=2"]);
  expect(node.probe).toBe(2);
});

it("writes nothing when a spread is replaced by an equal one", () => {
  const { app, writes } = setup();
  flushSync(() => app.setExtra({ spreadProbe: "a", other: 2 }));
  expect(writes).toEqual([]);
});

it("resets a prop a spread drops and writes it again when it returns", () => {
  const { app, node, writes } = setup();
  flushSync(() => app.setExtra({ other: 3 }));
  expect(writes.sort()).toEqual(["other=3", "spreadProbe=undefined"]);
  expect(node.spreadProbe).toBeUndefined();
  writes.length = 0;
  flushSync(() => app.setExtra({ other: 3, spreadProbe: "a" }));
  expect(writes).toEqual(["spreadProbe=a"]);
  expect(node.steady).toBe("kept");
});
