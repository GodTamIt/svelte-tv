// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { parse } from "acorn";
import { minify } from "terser";

const [tools, mode] = process.argv.slice(2);
if (!tools || (mode !== undefined && mode !== "--check")) {
  throw new Error("Usage: node scripts/vector-raster/generate.mjs <tool-install-directory> [--check]");
}
const require = createRequire(resolve(tools, "package.json"));
const binaryen = resolve(tools, "node_modules/binaryen");
const wasm = require.resolve("@resvg/resvg-wasm/index_bg.wasm");
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
if (JSON.parse(readFileSync(resolve(binaryen, "package.json"), "utf8")).version !== "132.0.0" ||
    hash(readFileSync(wasm)) !== "22bf6e9f9a100d972da0411a69c5ba504367fc1fa87b3b64e3f35e53926d2d70") {
  throw new Error("Expected Binaryen 132.0.0 and the published @resvg/resvg-wasm 2.6.2 binary");
}
const js = execFileSync(process.execPath, [resolve(binaryen, "bin/wasm2js"), wasm, "-Oz", "--deterministic"], {
  encoding: "utf8",
  maxBuffer: 32 * 1024 * 1024,
});
const importLine = "import * as wbg from 'wbg';";
const end = js.indexOf("\nvar retasmFunc = asmFunc({");
if (!js.startsWith(importLine) || end < 0) throw new Error("Unexpected wasm2js factory");
const factory = js.slice(importLine.length, end).trim();
const grow = "if ((oldPages < newPages) && (newPages < 65536)) {\n   var newBuffer = new ArrayBuffer(newPages << 16);";
if (!factory.includes(grow)) throw new Error("Unexpected wasm2js memory growth");
// The generated growth routine otherwise reports success past its own heap limit.
const guarded = factory.replace(grow, `if (pagesToAdd && (newPages <= oldPages || newPages >= 32768)) return -1;
  if (oldPages < newPages) {
   var newBuffer;
   try { newBuffer = new ArrayBuffer(newPages << 16); } catch (_) { return -1; }`);
const body = `function createResvgExports(imports) {\n${guarded}\nreturn asmFunc(imports);\n}`;
const { code } = await minify(body, { ecma: 5, compress: false, mangle: true });
parse(code, { ecmaVersion: 5 });
const source = `/*! @resvg/resvg-wasm 2.6.2 (MPL-2.0); see LICENSES/resvg-wasm-NOTICES.txt */\n${code}\nexport { createResvgExports };\n`;
const bytes = gzipSync(source, { level: 9 });
const output = new URL("../../src/vendor/vector-raster/factory.mjs.gz", import.meta.url);
if (mode === "--check") {
  if (!bytes.equals(readFileSync(output))) throw new Error("Generated SVG raster payload differs");
} else {
  writeFileSync(output, bytes);
}
console.log(`resvg factory: ${Buffer.byteLength(source)} JS bytes, ${bytes.length} gzip bytes, SHA-256 ${hash(bytes)}`);
