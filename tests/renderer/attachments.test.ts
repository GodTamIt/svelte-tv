// SPDX-License-Identifier: Apache-2.0

import { flushSync, mount, unmount } from "svelte";
import { expect, it, vi } from "vitest";
import renderer from "svelte-tv-native/renderer";
import type { ElementNode } from "../../src/core/elementNode.js";
import Attachments from "./Attachments.svelte";

it("runs both forms of attachment on View and Text and cleans up on replacement and unmount", async () => {
  const target = renderer.createElement("view");
  const record = vi.fn<(phase: string, node: ElementNode) => void>();
  const app = mount(Attachments, { target, renderer, props: { record } });

  try {
    flushSync();
    const [view, text] = target.children as ElementNode[];
    if (!view || !text) throw new Error("Expected both scene nodes");
    expect(view.id).toBe("view");
    expect(view.width).toBe(120);
    expect((view.onEnter as () => unknown)()).toBe(true);
    expect(text.id).toBe("text");
    expect(text.text).toBe("caption");

    const callsOn = (node: ElementNode) => record.mock.calls
      .filter(([, actual]) => actual === node).map(([phase]) => phase);
    for (const node of [view, text]) {
      expect(callsOn(node).sort()).toEqual(["+direct first", "+spread first"]);
    }

    flushSync(() => app.replace());
    for (const node of [view, text]) {
      const calls = callsOn(node);
      expect(calls.filter((phase) => phase.includes("direct"))).toEqual(["+direct first", "-direct first", "+direct next"]);
      expect(calls.filter((phase) => phase.includes("spread"))).toEqual(["+spread first", "-spread first", "+spread next"]);
    }

    record.mockClear();
    flushSync(() => app.clear(true));
    flushSync(() => app.replace());
    for (const node of [view, text]) {
      const calls = callsOn(node);
      expect(calls.filter((phase) => phase.includes("direct"))).toEqual(["-direct next", "+direct next"]);
      expect(calls.filter((phase) => phase.includes("spread"))).toEqual(["-spread next", "+spread next"]);
    }
    record.mockClear();
  } finally {
    await unmount(app);
  }

  expect(record.mock.calls.map(([phase, node]) => `${node.id}: ${phase}`).sort()).toEqual([
    "text: -direct next", "text: -spread next", "view: -direct next", "view: -spread next",
  ]);
  expect(target.children).toEqual([]);
});
