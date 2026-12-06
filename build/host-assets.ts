// SPDX-License-Identifier: BSD-2-Clause

import { readFile } from "node:fs/promises";
import type { Plugin } from "vite";

export function hostAssets(dir: URL, names: string[], prefix = ""): Plugin {
  return {
    name: "gallery:host-assets",
    apply: "build",
    async generateBundle() {
      for (const name of names) {
        const source = await readFile(new URL(name, dir));
        this.emitFile({ type: "asset", fileName: prefix ? `${prefix}/${name}` : name, source });
      }
    },
  };
}
