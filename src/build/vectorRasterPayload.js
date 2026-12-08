// SPDX-License-Identifier: Apache-2.0
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const id = "virtual:sveltetv-vector-raster";
const payload = fileURLToPath(new URL("../vendor/vector-raster/factory.mjs.gz", import.meta.url));

/** @returns {import("vite").Plugin} */
export function vectorRasterPayload() {
  return {
    name: "sveltetv:vector-raster-payload",
    resolveId(source) {
      if (source === id) return `\0${id}`;
    },
    async load(source) {
      if (source !== `\0${id}`) return;
      this.addWatchFile(payload);
      return gunzipSync(await readFile(payload)).toString("utf8");
    },
  };
}
