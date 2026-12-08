// SPDX-License-Identifier: Apache-2.0
//
// Installs the package staged in dist/npm into a throwaway app outside the
// repository, then type-checks and builds that app as a consumer would. It
// catches exports that point nowhere, declarations that don't resolve, and
// components that only compile from source.

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const staged = join(root, "dist/npm");
const manifestPath = join(staged, "package.json");
if (!existsSync(manifestPath)) throw new Error("Run `npm run package` first");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

const app = mkdtempSync(join(tmpdir(), "sveltetv-consumer."));
try {
  cpSync(join(root, "scripts/consumer"), app, { recursive: true });
  writeFileSync(join(app, "package.json"), JSON.stringify({ name: "consumer", private: true, type: "module" }));
  const modules = join(app, "node_modules");
  mkdirSync(modules);
  // The repository's dependencies stand in for the consumer's; the package
  // itself is copied so it resolves its own imports from the app.
  for (const name of readdirSync(join(root, "node_modules"))) {
    if (name !== manifest.name && name !== ".bin") symlinkSync(join(root, "node_modules", name), join(modules, name));
  }
  cpSync(staged, join(modules, manifest.name), { recursive: true });

  const run = (script, ...args) => execFileSync(process.execPath, [join(root, "node_modules", script), ...args], { cwd: app, stdio: "inherit" });
  run("svelte-check/bin/svelte-check", "--tsconfig", "./tsconfig.json", "--fail-on-warnings");
  for (const mode of ["production", "classic"]) {
    const out = `dist/${mode}`;
    run("vite/bin/vite.js", "build", "--mode", mode, "--outDir", out);
    const files = readdirSync(join(app, out), { recursive: true });
    if (files.some(file => /\.(?:svg|wasm)$/.test(file))) {
      throw new Error(`The ${mode} consumer build emitted a separate SVG or rasterizer asset`);
    }
    const code = files.filter(file => file.endsWith(".js")).map(file => readFileSync(join(app, out, file), "utf8"));
    const house = /["']?commands["']?:\s*\[0,\s*219\.31,\s*108\.68,/;
    if (!code.some(text => house.test(text))) {
      throw new Error(`The ${mode} consumer build did not inline the house vector commands`);
    }
    if (!code.some(text => /<linearGradient id=\\?"consumer-pin/.test(text))) {
      throw new Error(`The ${mode} consumer build did not inline the canonical pin SVG`);
    }
  }
  console.log("The staged package type-checks and builds in a consumer app (modern and classic)");
} finally {
  rmSync(app, { recursive: true, force: true });
}
