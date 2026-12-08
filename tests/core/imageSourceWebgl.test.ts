// SPDX-License-Identifier: Apache-2.0

import { RendererCore } from "../../src/engine/index.js";
import { expect, it } from "vitest";
import { ElementNode } from "../../src/core/elementNode.js";
import { defineVector } from "../../src/vector.js";

const vector = defineVector({ viewBox: [0, 0, 24, 24], paths: [] });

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

it("applies and removes the default vector tint on an existing view", () => {
  const renderer = new RendererCore();
  const node = renderer.createNode({ parent: renderer.root, w: 24, h: 24, color: 0 });
  const element = new ElementNode("view");
  element.lng = node;
  element.rendered = true;
  element.transition = { color: { duration: 100 } };

  element.vector = vector;
  expect(node.color).toBe(0xffffffff);
  renderer.update();
  element.vector = undefined;
  expect(node.color).toBe(0);
  renderer.update();
  expect(renderer.stream.quadCount).toBe(0);
});

it("keeps tint on the fallback image without treating a shadowed src as a fallback", () => {
  const renderer = new RendererCore();
  const node = renderer.createNode({ parent: renderer.root, color: 0 });
  const element = new ElementNode("view");
  element.lng = node;
  element.rendered = true;

  element.vector = vector;
  element.src = "image.png";
  element.vector = null;
  expect(node.imageState).toBe("loading");
  expect(node.color).toBe(0xffffffff);

  element.vector = vector;
  element.texture = null;
  element.vector = undefined;
  expect(node.src).toBe("image.png");
  expect(node.imageState).toBe("none");
  expect(node.color).toBe(0);
});

it("restores an authored transparent tint when vector takes precedence over src", () => {
  const renderer = new RendererCore();
  const node = renderer.createNode({ parent: renderer.root });
  const element = new ElementNode("view");
  element.lng = node;
  element.rendered = true;
  element.color = 0;
  element.src = "image.png";
  expect(node.color).toBe(0xffffffff);

  element.vector = vector;
  element.src = undefined;
  expect(node.color).toBe(0);
  element.vector = undefined;
  expect(node.color).toBe(0);
});

it("does not make the default vector tint an authored color when a state ends", () => {
  const renderer = new RendererCore();
  const node = renderer.createNode({ parent: renderer.root, color: 0 });
  const element = new ElementNode("view");
  element.lng = node;
  element.rendered = true;
  element.vector = vector;
  element.$focus = { color: 0xff0000ff };

  element.states.add("$focus");
  expect(node.color).toBe(0xff0000ff);
  element.states.remove("$focus");
  expect(node.color).toBe(0xffffffff);
  element.vector = undefined;
  expect(node.color).toBe(0);
});

it("does not let a pending src color transition hide a newly assigned vector", () => {
  const renderer = new RendererCore();
  const node = renderer.createNode({ parent: renderer.root, src: "image.png" });
  const element = new ElementNode("view");
  element.lng = node;
  element.rendered = true;
  element.transition = { color: { duration: 100 } };

  element.src = undefined;
  element.vector = vector;
  renderer.step(100);
  expect(node.color).toBe(0xffffffff);
});
