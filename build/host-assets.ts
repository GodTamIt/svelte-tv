// SPDX-License-Identifier: BSD-2-Clause

import { readFile } from "node:fs/promises";
import type { Plugin } from "vite";

export function hostAssets(dir: URL, names: string[]): Plugin {
  return {
    name: "gallery:host-assets",
    apply: "build",
    async generateBundle() {
      for (const fileName of names) {
        const source = await readFile(new URL(fileName, dir));
        this.emitFile({ type: "asset", fileName, source });
      }
    },
  };
}
