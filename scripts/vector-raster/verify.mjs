// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { Resvg } from "@resvg/resvg-js";
import { chromium } from "playwright-core";
import { build } from "vite";
import { classicPage } from "../../src/build/index.js";
import { vectorRasterPayload } from "../../src/build/vectorRasterPayload.js";

const [font, chrome] = process.argv.slice(2);
if (!font || !chrome) throw new Error("Usage: node scripts/vector-raster/verify.mjs /path/to/DejaVuSans.ttf /path/to/chrome");
const fontOptions = { font: { loadSystemFonts: false, fontFiles: [font], defaultFontFamily: "DejaVu Sans" } };
const src = new URL("../../src/", import.meta.url);
const raw = readFileSync(new URL("./general.svg", import.meta.url), "utf8");
const authored = new Resvg(raw, fontOptions);
const canonical = authored.toString();
assert.doesNotMatch(canonical, /<(text|use)\b/);
assert.deepEqual(new Resvg(canonical).render().pixels, authored.render().pixels);
const svg = `<!-- Café Ω 😀 -->${canonical}`;
const aligned = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10" viewBox="0 0 10 10" preserveAspectRatio="xMaxYMin meet"><rect width="10" height="10" fill="red"/></svg>';
const sample = (svg, nw, nh, w, h) => {
  const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${nw} ${nh}" preserveAspectRatio="none">${svg}</svg>`;
  const result = new Resvg(source).render();
  assert.equal(result.width, w);
  assert.equal(result.height, h);
  return { svg, nw, nh, w, h, pixels: result.pixels };
};
const samples = [sample(svg, 96, 64, 96, 64), sample(svg, 96, 64, 197, 93), sample(aligned, 20, 10, 43, 13)];
const growth = sample(svg, 96, 64, 1501, 901);
const hash = (pixels) => {
  let result = 2166136261;
  for (let i = 0; i < pixels.length; i++) result = Math.imul(result ^ pixels[i], 16777619);
  return result >>> 0;
};
const alphaOffset = (33 * 96 + 10) * 4;
assert.deepEqual([...samples[0].pixels.subarray(alphaOffset, alphaOffset + 4)], [100, 50, 25, 128]);
assert.ok(samples[0].pixels.subarray(46 * 96 * 4, 59 * 96 * 4).some((byte, i) => i % 4 === 3 && byte > 0), "outlined text missing");
const compiled = new Map(["vector-raster.ts", "vendor/vector-raster/binding.ts", "vendor/vector-raster/utf8.ts"].map((path) => {
  const url = new URL(path, src);
  return [url.href, stripTypeScriptTypes(readFileSync(url, "utf8"))];
}));
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "virtual:sveltetv-vector-raster") return { url: "sveltetv:raster", shortCircuit: true };
    if (context.parentURL?.startsWith(src.href) && /\/(binding|utf8)\.js$/.test(specifier)) {
      return next(specifier.slice(0, -3) + ".ts", context);
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (compiled.has(url)) return { format: "module", source: compiled.get(url), shortCircuit: true };
    if (url !== "sveltetv:raster") return next(url, context);
    return {
      format: "module",
      source: gunzipSync(readFileSync(new URL("vendor/vector-raster/factory.mjs.gz", src))),
      shortCircuit: true,
    };
  },
});
const excluded = ["WebAssembly", "TextEncoder", "TextDecoder", "FinalizationRegistry", "fetch"];
const descriptors = excluded.map((key) => Object.getOwnPropertyDescriptor(globalThis, key));
try {
  for (const key of excluded) Object.defineProperty(globalThis, key, { value: undefined, configurable: true });
  const { rasterizeSvg } = await import(new URL("vector-raster.ts", src));
  for (const { svg, nw, nh, w, h, pixels } of [...samples, growth, samples[0]]) {
    assert.deepEqual(Buffer.from(rasterizeSvg(svg, nw, nh, w, h)), pixels);
  }
  assert.throws(() => rasterizeSvg("<g>", 96, 64, 96, 64), /SVG|XML/i);
  assert.deepEqual(Buffer.from(rasterizeSvg(svg, 96, 64, 96, 64)), samples[0].pixels);
  assert.throws(() => rasterizeSvg(svg, 96, 64, 0, 1), RangeError);
  const external = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><image width="10" height="10" href="https://example.invalid/x.png"/></svg>';
  assert.throws(() => rasterizeSvg(external, 10, 10, 10, 10), /external images/);
  console.log("Node without browser APIs: all four sizes byte-identical to native resvg");
} finally {
  for (let i = 0; i < excluded.length; i++) Object.defineProperty(globalThis, excluded[i], descriptors[i]);
  hooks.deregister();
}

const temp = mkdtempSync(join(tmpdir(), "sveltetv-vector-raster."));
try {
  const index = join(temp, "index.html");
  const entry = join(temp, "entry.mjs");
  writeFileSync(index, `<!doctype html><pre id="result">pending</pre><script>${excluded.map((key) => `window.${key}=void 0;`).join("")}</script><script type="module" src="entry.mjs"></script>`);
  const run = (outDir) => build({ root: temp, configFile: false, publicDir: false,
    plugins: [vectorRasterPayload(), classicPage({ index, entry: "entry.mjs", fileName: "app.js" })],
    build: { outDir, reportCompressedSize: false },
  });
  writeFileSync(entry, 'document.getElementById("result").textContent = "fast";');
  await run("fast");
  assert.doesNotMatch(readFileSync(join(temp, "fast/app.js"), "utf8"), /@resvg\/resvg-wasm|__wbg_renderedimage_free/);
  const expected = samples.map(({ pixels, ...sample }) => ({ ...sample, base64: pixels.toString("base64") }));
  const { pixels, ...large } = growth;
  writeFileSync(entry, `
import { rasterizeSvg } from ${JSON.stringify(new URL("vector-raster.ts", src).pathname)};
const hash = ${hash.toString()};
const samples = ${JSON.stringify(expected)};
const large = ${JSON.stringify(large)};
const result = document.getElementById("result");
function raster(s) { return rasterizeSvg(s.svg, s.nw, s.nh, s.w, s.h); }
try {
  if (${excluded.map((key) => `typeof ${key} !== "undefined"`).join(" || ")}) throw new Error("browser APIs still installed");
  for (const s of samples) {
    const pixels = raster(s), expected = atob(s.base64);
    if (pixels.length !== expected.length) throw new Error("wrong length");
    for (let i = 0; i < pixels.length; i++) if (pixels[i] !== expected.charCodeAt(i)) throw new Error("mismatch at byte " + i);
  }
  if (hash(raster(large)) !== ${hash(pixels)}) throw new Error("memory growth mismatch");
  if (hash(raster(samples[0])) !== ${hash(samples[0].pixels)}) throw new Error("repeat mismatch");
  result.textContent = "ok";
} catch (error) { result.textContent = String(error.stack || error); }
`);
  await run("classic");
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage();
    const requests = [];
    page.on("request", (request) => requests.push(request.url()));
    await page.goto(pathToFileURL(join(temp, "classic/index.html")).href);
    assert.equal(await page.locator("#result").textContent(), "ok");
    assert.ok(requests.every((url) => url.startsWith("file:")), "classic renderer made a network request");
    const bytes = readFileSync(join(temp, "classic/app.js"));
    assert.match(bytes.toString("utf8"), /@resvg\/resvg-wasm 2\.6\.2/);
    console.log(`Classic file: ${bytes.length} bytes including core-js and fixture; no network; pixel parity passed`);
  } finally {
    await browser.close();
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
