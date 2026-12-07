// SPDX-License-Identifier: BSD-2-Clause

import { parse } from "svelte/compiler";

/** Must match `SCENE_PREFIX` in `src/renderer.ts`. */
const PREFIX = "scene-";
const SCENE_TAGS = new Set(["view", "text", "node"]);
const BOOLEAN_SHORTHANDS = new Set([
  "autosize", "center", "centerX", "centerY", "clipping", "debug", "flexItem",
  "forwardStates", "hidden", "ignoreParentAlpha", "preserve", "skipFocus",
]);
const HANDLER = /^on[A-Z]/;
const SKIP = new Set(["parent", "metadata", "instance", "module", "css", "options"]);

/**
 * Rewrites what the Svelte compiler would mishandle on scene elements before
 * it sees them:
 *
 * - It compiles any `on*` attribute into an event listener whose wrapper
 *   drops the handler's return value, and turns an object such as `onEvent`
 *   into a function. A scene handler's `true` consumes a remote key, so the
 *   attributes on scene tags are renamed for the renderer to assign as
 *   properties. Spread props can't be seen here; `View` and `Text` forward
 *   those.
 * - It emits empty strings for bare attributes outside its own list of HTML
 *   boolean attributes. Scene shorthands need to pass `true` instead.
 * - It rejects `transition:`, `in:` and `out:` under a custom renderer. They
 *   become attributes the renderer hands to Svelte's transition machinery;
 *   see `src/transition/runtime.ts`. Like Svelte, they belong on elements,
 *   not components.
 *
 * @param {string} code
 * @param {string} [filename]
 * @returns {string | undefined}
 */
export function rewriteSceneMarkup(code, filename) {
  if (!/<(?:view|text|node)[\s/>]/.test(code)) {
    return undefined;
  }
  let ast;
  try {
    ast = parse(code, { modern: true, filename });
  } catch {
    // Leave anything this parser can't read to the Svelte compiler's diagnostics.
    return undefined;
  }
  /** @type {Array<{ start: number; end: number; text: string }>} */
  const edits = [];
  /** @param {any} element */
  const rewrite = (element) => {
    let intro = false;
    let outro = false;
    for (const attribute of element.attributes) {
      if (attribute.type === "Attribute" && HANDLER.test(attribute.name)) {
        const shorthand = code[attribute.start] === "{";
        edits.push(shorthand
          ? { start: attribute.start, end: attribute.end, text: `${PREFIX}${attribute.name}={${attribute.name}}` }
          : { start: attribute.start, end: attribute.start, text: PREFIX });
      } else if (attribute.type === "Attribute" && attribute.value === true && BOOLEAN_SHORTHANDS.has(attribute.name)) {
        edits.push({ start: attribute.end, end: attribute.end, text: "={true}" });
      } else if (attribute.type === "TransitionDirective") {
        const label = attribute.intro && attribute.outro ? "transition" : attribute.intro ? "in" : "out";
        if ((attribute.intro && intro) || (attribute.outro && outro)) {
          throw new Error(`${filename ?? "Svelte component"}: an element can only have one \`${label}:\` transition (line ${line(code, attribute.start)})`);
        }
        intro ||= attribute.intro;
        outro ||= attribute.outro;
        const direction = attribute.intro && attribute.outro ? "both" : label;
        const global = attribute.modifiers.includes("global") ? "-global" : "";
        const params = attribute.expression
          ? `, (${code.slice(attribute.expression.start, attribute.expression.end)})`
          : "";
        edits.push({
          start: attribute.start,
          end: attribute.end,
          text: `${PREFIX}transition-${direction}${global}={() => [${attribute.name}${params}]}`,
        });
      }
    }
  };
  /** @param {unknown} node */
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    const element = /** @type {Record<string, any>} */ (node);
    if (element.type === "RegularElement" && SCENE_TAGS.has(element.name)) rewrite(element);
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

/** @param {string} code @param {number} index */
function line(code, index) {
  let count = 1;
  for (let i = 0; i < index; i++) if (code.charCodeAt(i) === 10) count++;
  return count;
}

/**
 * {@link rewriteSceneMarkup} as a Svelte preprocessor. `svelteTV()` runs it
 * after the app's own; tools such as svelte-check pick it up from there.
 *
 * @returns {import("svelte/compiler").PreprocessorGroup}
 */
export function scenePreprocess() {
  return {
    name: "sveltetv:scene-markup",
    markup({ content, filename }) {
      const code = rewriteSceneMarkup(content, filename);
      return code === undefined ? undefined : { code };
    },
  };
}
