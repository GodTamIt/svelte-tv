// SPDX-License-Identifier: BSD-2-Clause

import { parse } from "svelte/compiler";

/** Must match `HANDLER_PREFIX` in `src/renderer.ts`. */
const PREFIX = "scene-";
const SCENE_TAGS = new Set(["view", "text", "node"]);
const HANDLER = /^on[A-Z]/;
const SKIP = new Set(["parent", "metadata", "instance", "module", "css", "options"]);

/**
 * Svelte compiles any `on*` attribute into an event listener whose wrapper
 * drops the handler's return value, and turns an object such as `onEvent`
 * into a function. A scene handler's `true` consumes a remote key, so rename
 * the attributes on scene tags for the renderer to assign as properties.
 * Spread props can't be seen here; `View` and `Text` forward those.
 *
 * @param {string} code
 * @returns {string | undefined}
 */
export function renameSceneHandlers(code) {
  if (!code.includes("on")) return undefined;
  let ast;
  try {
    ast = parse(code, { modern: true });
  } catch {
    // Leave anything this parser can't read to the Svelte compiler's diagnostics.
    return undefined;
  }
  /** @type {Array<{ start: number; end: number; text: string }>} */
  const edits = [];
  /** @param {unknown} node */
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    const element = /** @type {Record<string, any>} */ (node);
    if (element.type === "RegularElement" && SCENE_TAGS.has(element.name)) {
      for (const attribute of element.attributes) {
        if (attribute.type !== "Attribute" || !HANDLER.test(attribute.name)) continue;
        const shorthand = code[attribute.start] === "{";
        edits.push(shorthand
          ? { start: attribute.start, end: attribute.end, text: `${PREFIX}${attribute.name}={${attribute.name}}` }
          : { start: attribute.start, end: attribute.start, text: PREFIX });
      }
    }
    for (const key in element) if (!SKIP.has(key)) visit(element[key]);
  };
  visit(ast.fragment);
  if (!edits.length) return undefined;
  let result = code;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
  }
  return result;
}

/**
 * A Vite plugin that runs {@link renameSceneHandlers} after the app's Svelte
 * preprocessors and before the compiler. List it before `svelte()`.
 */
export function sceneHandlers() {
  return {
    name: "svelte-tv:scene-handlers",
    transform: {
      filter: { id: /\.svelte$/ },
      /** @param {string} code */
      handler(code) {
        const renamed = renameSceneHandlers(code);
        return renamed === undefined ? undefined : { code: renamed, map: null };
      },
    },
  };
}
