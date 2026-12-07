// SPDX-License-Identifier: Apache-2.0

import { RendererCore } from "../../src/engine/index.js";
import { expect, it } from "vitest";
import { ElementNode } from "../../src/core/elementNode.js";

it("clears a WebGL node source without bypassing its color transition", () => {
  const renderer = new RendererCore();
  const texture = renderer.createTexture("ImageTexture", { src: "texture.png" });
  const node = renderer.createNode({
    parent: renderer.root,
    texture,
    src: "first.png",
  });
  const element = new ElementNode("view");
  element.lng = node;
  element.rendered = true;
  element.transition = { color: { duration: 100 } };

  expect(node.color).toBe(0xffffffff);
  element.src = undefined;
  expect(node.src).toBeNull();
  expect(node.texture).toBeNull();
  expect(node.color).toBe(0xffffffff);

  renderer.step(100);
  expect(node.color).toBe(0x00000000);
});
