// SPDX-License-Identifier: Apache-2.0

import { type INode, RendererCore } from "../../src/engine/index.js";
import { LinearGradient, RadialGradient, Rounded } from "../../src/engine/webgl-shaders.js";
import { flushSync } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import { createRenderer } from "../../src/mount.js";
import renderer from "../../src/renderer.js";
import ShaderScene from "./ShaderScene.svelte";

vi.mock("../../src/engine/index.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../src/engine/index.js")>();
  class HeadlessRenderer extends original.RendererCore {
    destroy() { this.root.destroy(); }
  }
  return { ...original, RendererMain: HeadlessRenderer };
});

let scene: ReturnType<typeof createRenderer> | undefined;

afterEach(async () => {
  await scene?.destroy();
  scene = undefined;
});

it("supplies the default shaders before the first WebGL scene node", () => {
  scene = createRenderer();
  const node = renderer.createElement("view");
  node.borderRadius = 12;
  renderer.insert(scene.rootNode, node, null);

  expect((node.lng as INode).shader?.shaderType).toBe(Rounded);
  const backend = scene.renderer as RendererCore;
  for (const name of [
    "shadow", "roundedWithBorder", "roundedWithShadow", "roundedWithBorderWithShadow",
    "holePunch", "radialGradient", "linearGradient",
  ]) {
    expect(backend.createShader(name), name).not.toBeNull();
  }
});

it("lets consumers opt out and register replacements before creating nodes", () => {
  const options = { defaultShaders: false };
  scene = createRenderer(options);
  const backend = scene.renderer as RendererCore;
  expect(options).toEqual({ defaultShaders: false });

  const custom = { ...Rounded };
  backend.registerShaderType("rounded", custom);
  const node = renderer.createElement("view");
  node.borderRadius = 12;
  renderer.insert(scene.rootNode, node, null);

  expect((node.lng as INode).shader?.shaderType).toBe(custom);
});

it("removes an optional gradient and leaves the solid node color on remount", () => {
  scene = createRenderer();
  const app = scene.render(ShaderScene);
  flushSync();
  const root = scene.rootNode;
  const solid = root.searchChildrenById("solid")!.lng as INode;
  expect(solid.shader?.shaderType).toBe(LinearGradient);

  flushSync(() => app.setOpen(true));
  expect(solid.shader).toBeNull();
  expect(solid.color).toBe(0x223344ff);

  flushSync(() => app.setMounted(false));
  flushSync(() => app.setMounted(true));
  const remounted = root.searchChildrenById("solid")!.lng as INode;
  expect(remounted).not.toBe(solid);
  expect(remounted.shader).toBeNull();
  expect(remounted.color).toBe(0x223344ff);

  flushSync(() => app.setOpen(false));
  expect(remounted.shader?.shaderType).toBe(LinearGradient);
});

it("preserves an explicit shader or another active raw effect when removing a gradient", () => {
  scene = createRenderer();
  const app = scene.render(ShaderScene);
  flushSync();
  const explicit = scene.rootNode.searchChildrenById("explicit")!.lng as INode;
  const backend = scene.renderer as RendererCore;
  const custom = backend.createShader("linearGradient", { colors: [0xffffffff, 0xffffffff] });
  explicit.shader = custom;
  const radial = scene.rootNode.searchChildrenById("radial")!.lng as INode;
  const radialShader = radial.shader;
  expect(radialShader?.shaderType).toBe(RadialGradient);

  flushSync(() => app.setOpen(true));
  expect(explicit.shader).toBe(custom);
  expect(radial.shader).toBe(radialShader);
});

it("does not register defaults in a shader-disabled build", async () => {
  vi.resetModules();
  vi.stubGlobal("SVELTETV_DISABLE_SHADERS", true);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const { startRenderer, destroyRenderer } = await import("../../src/core/lightningInit.js");
    const backend = startRenderer({ defaultShaders: true });
    try {
      expect(backend.createShader("rounded")).toBeNull();
    } finally {
      destroyRenderer(backend);
    }
  } finally {
    warn.mockRestore();
    vi.unstubAllGlobals();
    vi.resetModules();
  }
});
