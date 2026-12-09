# Svelte in a TV scene

Compile the app and its scene components with `svelteTV()` rather than the DOM Svelte plugin. The framework pins the compiler and runtime to the same Svelte version because the custom renderer protocol is experimental.

Use Svelte components, runes, derived state, effects, context, snippets, keyed blocks, and component prop bindings as usual. Mount the top-level scene with `scene.render(App, props)` and `await scene.destroy()` before replacing the stage. Use the component [primitives](components.md) for routed and retained scenes, virtual lists, remote focus, deferred content, and renderer animation.

## Scene nodes, not DOM nodes

Use `View` and `Text` for reactive scene props, `style` objects, and spread props. For example, returning `true` from a `View`'s `onEnter` consumes the action before it reaches ancestors. The wrappers preserve these values instead of applying Svelte's HTML attribute and event semantics. `svelteTV()` does the same for handler props written on a lowercase `<view>` or `<text>`, but not for a spread onto one. A config that calls `svelte()` directly adds `scenePreprocess()` from `svelte-tv-native/vite` last in its `preprocess` to get this. `svelteTV()` replaces any `preprocess` in `svelte.config.js`; pass the app's preprocessors to it as `svelteTV({ preprocess })`. A style object supplies initial defaults; use explicit props for reactive geometry and other changing values.

For type checking, `svelte-check` uses the original handler names, not the `scene-` attributes emitted for the renderer. If your TypeScript project has no import from `svelte-tv-native` itself, load its scene tag declarations with `/// <reference types="svelte-tv-native" />` in an included `.d.ts` file, or add `svelte-tv-native` to `compilerOptions.types` if you already list types there.

Use `bind:ref` on the wrappers and `bind:this` on intrinsic `<view>` and `<text>` nodes. They expose `ElementNode`, which provides scene geometry, focus, and renderer-backed animation. Svelte attachments on either wrapper receive the same kind of node and can return a cleanup function. Attachments that expect an `HTMLElement` do not work on scene nodes.

To hide part of a scene without unmounting it, set `display="none"` on it. The node and its subtree leave the parent's flex layout and are not drawn, and the parent lays out again; the nodes, their textures and their own alpha stay, so setting `display` back (to `undefined`, `"block"` or `"flex"`) shows it without mounting anything. An element at `alpha={0}` keeps its room in the layout. Like alpha 0, `display="none"` keeps a node from mouse hits and from taking back focus, but key navigation can still reach a focusable node inside: give it `skipFocus` too. A flex parent also lays out again when a child's `width`, `height` or `flexItem` changes.

Set `opaque` on a node whose texture or colour covers every pixel of its box, such as a full-screen JPEG backdrop. While it draws at full alpha, axis-aligned, without rounded corners, a border or a shadow, and with its image loaded, the renderer skips the quads entirely under it, which a TV GPU otherwise fills only to cover them. It is a promise the renderer can't check: on an image with transparent pixels, what is under them disappears. Quads only partly under it are drawn as usual.

Scene components are client-rendered. The custom renderer does not hydrate HTML or support DOM-specific syntax such as `{@html}`, DOM-only bindings, or the `animate:` directive. Put any HTML-only controls or browser services in the host, outside the scene.

## Transitions

`transition:`, `in:` and `out:` work on `<view>`, `<text>` and `<node>` as they do on DOM elements, with the functions from `svelte-tv-native/transition`:

```svelte
<script lang="ts">
  import { fade, fly } from "svelte-tv-native/transition";
  import { quintOut } from "svelte/easing";
</script>

{#if open}
  <view in:fly={{ x: 120, easing: quintOut }} out:fade width={600} height={400} color={0x202020ff}>
    <Menu />
  </view>
{/if}
```

Svelte runs them, so they behave as its own: an outro holds its `{#if}` branch or `{#each}` item in the scene until it ends, a transition reversed midway retraces its path from where it is, and a transition is local unless marked `|global`, playing only when its own block, not an enclosing one, adds or removes it. A leaving node takes no new focus.

`fade`, `fly` and `scale` take Svelte's parameters, and any `svelte/easing` function. A custom transition returns `hidden`, the props the node has while out of view, in place of Svelte's `css`, and the renderer animates between those and the node's own props without running JavaScript each frame. It runs once the node is laid out, so it can read where the node settles. `tick` still runs each frame for effects props can't express. `onIntroStart`, `onIntroEnd`, `onOutroStart` and `onOutroEnd` on the node report progress.

```ts
import type { SceneTransition } from "svelte-tv-native/transition";

export const drop: SceneTransition<{ height: number }> = (node, { height }) => ({
  duration: 300,
  hidden: { y: node.y - height, alpha: 0 },
});
```

Directives go on scene elements, not on components such as `View`, as in Svelte. Wrap a component in a `<view>` to transition it.

`svelteTV()` leaves Svelte's experimental async compilation off. To opt in, set `compilerOptions.experimental.async` to `true` in the app's `svelte.config.js`. When the async runtime moves a live branch into a fragment, the scene detaches it from painting and input without destroying it. Autofocus requested offscreen waits until the branch rejoins the scene. Use `Suspense` and `lazy` for deferred content without experimental async compilation.

## Older browsers without Proxy

For old TV browsers, add `legacyProps()` and the appropriate [classic or hosted build](legacy-build.md). Use `$state.raw` for arrays and objects and reassign them to update dependents. Keep spread keys stable, including symbolic attachment keys: set the attachment value to `undefined` to detach without removing the key. See the [legacy runtime contract](../src/legacy/README.md).
