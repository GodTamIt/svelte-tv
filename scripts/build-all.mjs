// SPDX-License-Identifier: BSD-2-Clause

import { build } from "vite";
import { fileURLToPath } from "node:url";

const configFile = fileURLToPath(new URL("../examples/gallery/vite.config.ts", import.meta.url));
for (const mode of ["browser", "dom", "tizen", "webos", "android", "firebolt", "native"]) {
  await build({ configFile, mode });
}
