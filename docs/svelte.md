# Svelte in a TV scene

Compile the app and its scene components with `svelteTV()` rather than the DOM Svelte plugin. The framework pins the compiler and runtime to the same Svelte version because the custom renderer protocol is experimental.

Use Svelte components, runes, derived state, effects, context, snippets, keyed blocks, and component prop bindings as usual. Mount the top-level scene with `scene.render(App, props)` and `await scene.destroy()` before replacing the stage. Use the component [primitives](components.md) for routed and retained scenes, virtual lists, remote focus, deferred content, and renderer animation.

## Scene nodes, not DOM nodes

Use `View` and `Text` for reactive scene props, `style` objects, and spread props. For example, returning `true` from a `View`'s `onEnter` consumes the action before it reaches ancestors. The wrappers preserve these values instead of applying Svelte's HTML attribute and event semantics. `svelteTV()` does the same for handler props written on a lowercase `<view>` or `<text>`, but not for a spread onto one. A custom Vite or Vitest config lists `sceneHandlers()` from `svelte-tv/vite` before `svelte()` to get this. A style object supplies initial defaults; use explicit props for reactive geometry and other changing values.

Use `bind:ref` on the wrappers and `bind:this` on intrinsic `<view>` and `<text>` nodes. They expose `ElementNode`, which provides scene geometry, focus, and renderer-backed animation. Svelte attachments on either wrapper receive the same kind of node and can return a cleanup function. Attachments that expect an `HTMLElement` do not work on scene nodes.

Scene components are client-rendered. The custom renderer does not hydrate HTML or support DOM-specific syntax such as `{@html}`, DOM-only bindings, or standard `transition:` and `animate:` directives. Use scene transitions, `FadeInOut`, or `node.animate()` for TV animations. Put any HTML-only controls or browser services in the host, outside the scene.

## Older browsers without Proxy

For old TV browsers, add `legacyProps()` and the appropriate [classic or hosted build](legacy-build.md). Use `$state.raw` for arrays and objects and reassign them to update dependents. Keep spread keys stable, including symbolic attachment keys: set the attachment value to `undefined` to detach without removing the key. See the [legacy runtime contract](../src/legacy/README.md).
