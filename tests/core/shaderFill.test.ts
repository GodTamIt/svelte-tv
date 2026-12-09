// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from "vitest";
import { RendererCore } from "../../src/engine/index.js";
import { Uploader } from "../../src/engine/core/textures/Uploader.js";
import { LinearGradient, RadialGradient, Rounded } from "../../src/engine/webgl-shaders.js";
import type { ShaderType } from "../../src/engine/core/shaders/ShaderType.js";
import { ST_RENDERABLE } from "../../src/engine/core/nodes/NodeFlags.js";
import { I_STATE, I_STRIDE } from "../../src/engine/core/nodes/NodeLayout.js";

/** A headless renderer that keeps each compiled program's fragment source. */
function scene() {
  const renderer = new RendererCore();
  const fragments: string[] = [];
  const host = renderer.shaders.host;
  renderer.shaders.host = {
    ...host,
    register(vertex, fragment, ...rest) {
      const id = host.register(vertex, fragment, ...rest);
      fragments[id] = fragment;
      return id;
    },
  };
  const sink = {
    maxTextureSize: 4096,
    createPage: vi.fn(),
    uploadSubImage: vi.fn(),
    uploadTexture: vi.fn(),
    uploadCompressed: vi.fn(),
    deleteTexture: vi.fn(),
  };
  renderer.textures.sink = sink;
  const uploader = new Uploader(renderer.textures, sink, () => 0, () => {});
  /** Decode and upload every queued image, as a 1x1 texel. */
  const upload = () => {
    for (let id = renderer.textures.nextQueued(); id !== -1; id = renderer.textures.nextQueued()) {
      renderer.textures.decoded(id, new Uint8Array(4), 1, 1, false);
    }
    uploader.run(false, Infinity);
  };
  /** The fragment source of each op drawn by the last update, in order. */
  const drawn = () => {
    const out: string[] = [];
    for (let i = 0; i < renderer.ops.length; i++) out.push(fragments[renderer.ops.program[i]!]!);
    return out;
  };
  return { renderer, root: renderer.root, upload, drawn };
}

it.each([
  ["linearGradient", LinearGradient],
  ["radialGradient", RadialGradient],
  ["rounded", Rounded],
] as [string, ShaderType][])("draws a %s on a node without a texture without fetching the white texel", (name, type) => {
  const { renderer, root, upload, drawn } = scene();
  renderer.registerShaderType(name, type);
  const shader = renderer.createShader(name, name === "rounded" ? { radius: 8 } : { colors: [0x000000ff, 0x00000000] });
  renderer.createNode({ parent: root, w: 100, h: 100, color: 0x336699ff, shader });
  renderer.createNode({ parent: root, y: 200, w: 100, h: 100, src: "poster.png", shader });
  renderer.update();
  upload();
  renderer.update();

  const [plain, textured] = drawn();
  expect(drawn()).toHaveLength(2);
  expect(plain).not.toContain("texture2D");
  expect(textured).toContain("texture2D(u_texture,v_textureCoords)");
  // The same shader otherwise: only the texel differs.
  expect(plain).toBe(textured!.replace("texture2D(u_texture,v_textureCoords)", "vec4(1.0)"));
});

it("keeps a custom shader type on the program it declared", () => {
  const { renderer, root, drawn } = scene();
  const custom: ShaderType = {
    fragment: "precision mediump float;uniform sampler2D u_texture;varying vec2 v_textureCoords;" +
      "void main(){gl_FragColor=texture2D(u_texture,v_textureCoords);}",
  };
  renderer.registerShaderType("custom", custom);
  renderer.createNode({ parent: root, w: 100, h: 100, shader: renderer.createShader("custom") });
  renderer.update();
  expect(drawn()).toEqual([custom.fragment]);
});

it("does not draw a node at an alpha that rounds away, but keeps it renderable and loading", () => {
  const { renderer, root, upload } = scene();
  const image = renderer.createNode({ parent: root, w: 1920, h: 1080, src: "backdrop.png", alpha: 0.001 });
  const rect = renderer.createNode({ parent: root, w: 100, h: 100, color: 0xffffffff, alpha: 0.001 });
  renderer.update();
  upload();
  renderer.update();
  expect(image.imageState).toBe("loaded");
  const renderable = (id: number) => (renderer.nodes.u32[id * I_STRIDE + I_STATE]! & ST_RENDERABLE) !== 0;
  expect(renderable(image.id)).toBe(true);
  expect(renderable(rect.id)).toBe(true);
  expect(renderer.stream.quadCount).toBe(0);

  // Just past half an 8-bit step of the framebuffer, both draw.
  image.alpha = 0.002;
  rect.alpha = 0.002;
  renderer.update();
  expect(renderer.stream.quadCount).toBe(2);
});

it("draws a faint node whose shader type may write colour regardless of world alpha", () => {
  const { renderer, root } = scene();
  renderer.registerShaderType("solid", {
    fragment: "precision mediump float;void main(){gl_FragColor=vec4(1.0);}",
  });
  renderer.registerShaderType("linearGradient", LinearGradient);
  renderer.createNode({ parent: root, w: 100, h: 100, alpha: 0.001, shader: renderer.createShader("solid") });
  renderer.createNode({ parent: root, w: 100, h: 100, alpha: 0.001, shader: renderer.createShader("linearGradient") });
  renderer.update();
  expect(renderer.stream.quadCount).toBe(1);
});
