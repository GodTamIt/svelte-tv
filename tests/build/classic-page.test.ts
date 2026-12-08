// SPDX-License-Identifier: Apache-2.0

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { parse } from "acorn";
import { build } from "vite";
import { expect, it } from "vitest";
import { classicPage } from "svelte-tv-native/build";

const bootstrap = '<script type="module" src="./main.ts"></script>';
const page = (body: string) => `<!doctype html><html lang="en"><head><title>TV app</title></head><body>${body}</body></html>`;

async function buildPage(html: string, {
  source = "document.body.textContent = Array.from(['hello']).join();",
  sourcemap = false,
} = {}) {
  const root = await mkdtemp(join(tmpdir(), "sveltetv-classic-page."));
  try {
    const index = join(root, "index.html");
    await Promise.all([
      writeFile(index, html),
      writeFile(join(root, "main.ts"), source),
    ]);
    const result = await build({
      root,
      configFile: false,
      logLevel: "error",
      publicDir: false,
      plugins: [classicPage({ index, entry: "./main.ts", fileName: "app.js" })],
      build: { write: false, sourcemap },
    });
    const [bundle] = Array.isArray(result) ? result : [result];
    if (!bundle || !("output" in bundle)) throw new Error("Missing fixture bundle");
    return bundle.output;
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

it("rewrites one parsed module bootstrap and emits a standalone ES5 script", async () => {
  const inert = `<!-- ${bootstrap} --><template>${bootstrap}</template><noscript>${bootstrap}</noscript>`;
  const module = "<SCRIPT\n src='./main.ts' TYPE=module></SCRIPT>";
  const files = await buildPage(page(`${inert}\n${module}`));
  expect(files.map((file) => file.fileName).sort()).toEqual(["app.js", "index.html"]);
  const index = files.find((file) => file.fileName === "index.html");
  expect(index?.type === "asset" && index.source).toBe(page(`${inert}\n<script defer src="./app.js"></script>`));
  const script = files.find((file) => file.fileName === "app.js");
  if (script?.type !== "chunk") throw new Error("Missing fixture script");
  expect(script.imports).toEqual([]);
  expect(script.dynamicImports).toEqual([]);
  parse(script.code, { ecmaVersion: 5, sourceType: "script" });
}, 15_000);

it("lowers bundled Unicode regexp literals without rewriting a shadowed constructor", async () => {
  const files = await buildPage(page(bootstrap), { source: String.raw`
    const letters = /^\p{Letter}+$/u;
    class LocalRegExp {
      constructor(pattern, flags) { this.marker = pattern + ':' + flags; }
    }
    function shadowed(RegExp) {
      return new RegExp('^\\p{Letter}+$', 'u').marker;
    }
    document.body.textContent = JSON.stringify([
      ['Ω', '𐐀', 'Ω1'].map(text => letters.test(text)),
      shadowed(LocalRegExp),
    ]);
  ` });
  const script = files.find((file) => file.fileName === "app.js");
  if (script?.type !== "chunk") throw new Error("Missing fixture script");
  parse(script.code, { ecmaVersion: 5, sourceType: "script" });

  const document = { body: { textContent: "" } };
  runInNewContext(`
    function checkFlags(args) {
      if (typeof args[1] === 'string' && /[uv]/.test(args[1])) {
        throw new SyntaxError('Unsupported RegExp flags: ' + args[1]);
      }
    }
    RegExp = new Proxy(RegExp, {
      apply(target, receiver, args) {
        checkFlags(args);
        return Reflect.apply(target, receiver, args);
      },
      construct(target, args, newTarget) {
        checkFlags(args);
        return Reflect.construct(target, args, newTarget);
      },
    });
    ${script.code}
  `, { document });
  expect(JSON.parse(document.body.textContent)).toEqual([[true, true, false], String.raw`^\p{Letter}+$:u`]);
}, 15_000);

it("rejects sourcemaps instead of emitting mappings for the pre-lowered bundle", async () => {
  await expect(buildPage(page(bootstrap), { sourcemap: true })).rejects.toThrow(/classicPage does not support sourcemaps/);
});

it.each([
  ["missing", `<!-- ${bootstrap} -->`],
  ["duplicate", `${bootstrap}\n${bootstrap}`],
  ["unmatched", '<script type="module" src="./other.ts"></script>'],
  ["unclosed", '<script type="module" src="./main.ts">'],
  ["inline", '<script type="module" src="./main.ts">boot()</script>'],
  ["malformed", '<script type="module" src="./main.ts" src="./other.ts"></script>'],
])("rejects a %s bootstrap", async (_, html) => {
  await expect(buildPage(page(html))).rejects.toThrow(/Expected (exactly one|a valid, closed, empty) module script/);
});
