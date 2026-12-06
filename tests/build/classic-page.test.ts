// SPDX-License-Identifier: BSD-2-Clause

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "acorn";
import { build } from "vite";
import { expect, it } from "vitest";
import { classicPage } from "svelte-tv/build";

const bootstrap = '<script type="module" src="./main.ts"></script>';
const page = (body: string) => `<!doctype html><html lang="en"><head><title>TV app</title></head><body>${body}</body></html>`;

async function buildPage(html: string) {
  const root = await mkdtemp(join(tmpdir(), "svelte-tv-classic-page."));
  try {
    const index = join(root, "index.html");
    await Promise.all([
      writeFile(index, html),
      writeFile(join(root, "main.ts"), "document.body.textContent = Array.from(['hello']).join();"),
    ]);
    const result = await build({
      root,
      configFile: false,
      logLevel: "error",
      publicDir: false,
      plugins: [classicPage({ index, entry: "./main.ts", fileName: "app.js" })],
      build: { write: false },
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
