// SPDX-License-Identifier: BSD-2-Clause

import { compile, preprocess } from "svelte/compiler";
import { expect, it } from "vitest";
import { scenePreprocess } from "sveltetv/vite";

it("compiles scene boolean shorthands without changing explicit values or other attributes", async () => {
  const { code } = await preprocess(`
    <view skipFocus clipping autofocus id />
    <text skipFocus={false} />
    <node center />
    <div skipFocus />
  `, scenePreprocess());
  const { js } = compile(code, { experimental: { customRenderer: "sveltetv/renderer" } });
  expect(js.code).toMatch(/set_attribute\(\w+, 'skipFocus', true\)/);
  expect(js.code).toMatch(/set_attribute\(\w+, 'clipping', true\)/);
  expect(js.code).toMatch(/set_attribute\(\w+, 'center', true\)/);
  expect(js.code).toMatch(/set_attribute\(\w+, 'autofocus', true\)/);
  expect(js.code).toMatch(/set_attribute\(\w+, 'skipFocus', false\)/);
  expect(js.code).toContain("{ id: '' }");
  expect(js.code).toContain("['div', { skipFocus: '' }]");
});
