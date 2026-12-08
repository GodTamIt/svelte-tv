// SPDX-License-Identifier: Apache-2.0

import { readFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { normalizeGeneralSvg } from "./generalSvg.js";
import { vectorRasterPayload } from "./vectorRasterPayload.js";
import { normalizeVector } from "./vectorSvg.js";

const query = "?vector";
const vector = /\.svg\?vector$/;

/** @param {import("../vite.js").VectorAssetsOptions} [options] @returns {import("vite").Plugin} */
export function vectorAssets(options = {}) {
  const payload = vectorRasterPayload();
  let fontFiles;
  return {
    name: "sveltetv:vector-assets",
    enforce: "pre",
    config: () => ({ optimizeDeps: { exclude: ["svelte-tv-native/vector-raster"] } }),
    configResolved({ root }) {
      fontFiles = options.fontFiles?.map(file => resolve(root, file));
    },
    async resolveId(source, importer, options) {
      if (!vector.test(source)) return payload.resolveId.call(this, source, importer, options);
      const svg = source.slice(0, -query.length);
      const resolved = await this.resolve(svg, importer, { ...options, skipSelf: true });
      if (!resolved || resolved.external || !isAbsolute(resolved.id) || !resolved.id.endsWith(".svg") || /[?#\0]/.test(resolved.id)) {
        this.error(`Cannot resolve ${source} to a local SVG file${importer ? ` from ${importer}` : ""}`);
      }
      // Keep the physical path in the module id so edits invalidate the vector module.
      return `${resolved.id}${query}`;
    },
    async load(id) {
      if (!vector.test(id)) return payload.load.call(this, id);
      const file = id.slice(0, -query.length);
      this.addWatchFile(file);
      const svg = await readFile(file, "utf8");
      try {
        const data = normalizeVector(svg, file);
        return `export default ${JSON.stringify(data)};`;
      } catch {
        for (const font of fontFiles ?? []) this.addWatchFile(font);
        const { viewBox, svg: canonical } = await normalizeGeneralSvg(svg, file, { ...options, fontFiles });
        return `import { rasterizeSvg } from "svelte-tv-native/vector-raster";\nexport default { viewBox: ${JSON.stringify(viewBox)}, svg: ${JSON.stringify(canonical)}, rasterize: rasterizeSvg };`;
      }
    },
  };
}
