// SPDX-License-Identifier: BSD-2-Clause
// @vitest-environment jsdom

import { expect, it } from "vitest";
import { Config } from "../../src/core/config.js";
import { DOMRendererMain } from "../../src/core/dom-renderer/domRenderer.js";

it("writes a numeric default font weight without a unit", () => {
  const fontSettings = Config.fontSettings;
  Config.fontSettings = { ...fontSettings, fontWeight: 700 };
  const renderer = new DOMRendererMain({}, document.createElement("div"));
  try {
    expect(renderer.root.div!.style.fontWeight).toBe("700");
  } finally {
    renderer.destroy();
    Config.fontSettings = fontSettings;
  }
});

it("sizes the scaled root to the logical app size", () => {
  const renderer = new DOMRendererMain(
    { deviceLogicalPixelRatio: 0.5 },
    document.createElement("div"),
  );
  try {
    const style = renderer.root.div!.style;
    expect([style.width, style.height]).toEqual(["1920px", "1080px"]);
  } finally {
    renderer.destroy();
  }
});
