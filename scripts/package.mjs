// SPDX-License-Identifier: Apache-2.0
//
// Stages the npm package in dist/npm: svelte-package compiles src/ to
// JavaScript with declarations and keeps the components as .svelte, and the
// manifest points the repository's source exports at that output. The
// repository itself stays private, so only this directory can be published.

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "dist/npm");
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

rmSync(out, { recursive: true, force: true });
execFileSync(process.execPath, [join(root, "node_modules/@sveltejs/package/svelte-package.js"), "--input", "src", "--output", out], {
  cwd: root,
  stdio: "inherit",
});
// Contributor notes, not part of the package.
for (const note of ["AGENTS.md"]) rmSync(join(out, note), { force: true });

const outside = (path) => path.replace(/^\.\/src\//, "./");
const declaration = (path) => path.replace(/\.ts$/, ".d.ts");
const script = (path) => (path.endsWith(".ts") && !path.endsWith(".d.ts") ? path.replace(/\.ts$/, ".js") : path);

/** `./src/core/index.ts` → `./core/index.js`, with its declaration beside it. */
function compiled(target) {
  if (typeof target === "string") {
    const path = outside(target);
    return path === script(path) ? path : { types: declaration(path), svelte: script(path), default: script(path) };
  }
  const conditions = {};
  const source = Object.values(target).find((path) => path.endsWith(".ts") && !path.endsWith(".d.ts"));
  if (source && !("types" in target)) conditions.types = declaration(outside(source));
  for (const [condition, path] of Object.entries(target)) conditions[condition] = script(outside(path));
  return conditions;
}

const exports = {};
for (const [key, target] of Object.entries(manifest.exports)) {
  exports[key] = key === "./package.json" ? target : compiled(target);
}
for (const [key, target] of Object.entries(exports)) {
  if (key === "./package.json") continue;
  for (const path of typeof target === "string" ? [target] : Object.values(target)) {
    if (!existsSync(join(out, path))) throw new Error(`Export ${key} points at ${path}, which svelte-package did not write`);
  }
}

// npm checks a provenance statement against `repository`, so a release names
// the repository it was built in.
const github = process.env.GITHUB_REPOSITORY;
const repository = github ? { type: "git", url: `git+https://github.com/${github}.git` } : manifest.repository;

const published = {
  name: manifest.name,
  version: manifest.version,
  description: manifest.description,
  license: manifest.license,
  keywords: manifest.keywords,
  repository,
  homepage: github ? `https://github.com/${github}#readme` : manifest.homepage,
  bugs: github ? `https://github.com/${github}/issues` : manifest.bugs,
  type: manifest.type,
  engines: manifest.engines,
  svelte: "./index.js",
  types: "./index.d.ts",
  exports,
  dependencies: manifest.dependencies,
  peerDependencies: manifest.peerDependencies,
  peerDependenciesMeta: manifest.peerDependenciesMeta,
};
writeFileSync(join(out, "package.json"), JSON.stringify(published, null, 2) + "\n");
for (const file of ["README.md", "LICENSE", "NOTICE", "LICENSES"]) cpSync(join(root, file), join(out, file), { recursive: true });
for (const file of [
  "src/vendor/vector-raster/binding.ts",
  "src/vendor/vector-raster/utf8.ts",
  "scripts/vector-raster/generate.mjs",
  "scripts/vector-raster/README.md",
]) {
  cpSync(join(root, file), join(out, "LICENSES/resvg-source", file));
}
console.log(`Staged ${manifest.name}@${manifest.version} in ${out}`);
