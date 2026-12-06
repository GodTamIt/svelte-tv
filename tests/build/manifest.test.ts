// SPDX-License-Identifier: BSD-2-Clause

import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const manifest = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));

it("asks apps for the Svelte it is built and tested with", () => {
  // The renderer protocol and scene transitions read Svelte internals.
  expect(manifest.peerDependencies.svelte).toBe(manifest.devDependencies.svelte);
  expect(manifest.devDependencies.svelte).toMatch(/^\d+\.\d+\.\d+$/);
});
