# Scene components

Compile these components and your app with `svelteTV()` from `svelte-tv-native/vite`. Their children are Svelte snippets; `<view>` and `<text>` are scene nodes, not HTML elements. `View`, `Text`, and navigation components are available from `svelte-tv-native`. `svelte-tv-native/primitives` also exports navigation and the primitives below; routing and speech have narrower `svelte-tv-native/primitives/router` and `svelte-tv-native/primitives/announcer` entry points.

Use `View` and `Text` when passing scene `style` objects or spreading node props. On lowercase tags, `svelteTV()` hands handler props such as `onEnter` and `onEvent` to the node as written. A spread onto a lowercase tag goes through Svelte's attribute and event handling instead, which serializes a style object and drops a handler's `true` return. A focus handler that consumes a key should return `true`; unhandled keys travel up the focus path and can reach the host.

## Composition and loading

| API | Behavior |
| --- | --- |
| `Portal({ mount?, children })` | Mounts a snippet under a scene `ElementNode` or a node found by ID. Omit `mount` to use the scene root; an ID not found at lookup also falls back to the root. The content keeps the source component's Svelte context. It is not a DOM portal and does not track the appearance of a missing target. The content hides while a `KeepAlive`, `Visible` or `Suspense` around the portal hides its own; `useShown()` gives other components that render elsewhere the same signal. |
| `FocusScope({ onDismiss?, initialFocus?, fallbackFocus?, children?, ...viewProps })` | A modal `View`. While shown, the topmost scope contains scene focus and key dispatch. Unhandled Back or Escape is consumed and calls `onDismiss` if supplied; close the scope in that callback. Set `autofocus` on a child or return the first target from `initialFocus`. On close, focus returns to the opener if it can still take focus, or to `fallbackFocus`. Put the scope inside a `Portal` if it should draw above its route. |
| `KeepAlive({ id, active?, shouldDispose?, onAliveChange?, children, ...viewProps })` | Retains the subtree across deactivation or removal. Use unique IDs and `removeKeepAlive(id)` or `clearKeepAlive()` to dispose retained components when done. `shouldDispose(id)` can discard an existing entry on reactivation. |
| `Visible({ when, keyed?, children })` | By default, mounts on the first truthy `when`, then hides the retained subtree when false. With `keyed`, false removes the subtree and a change of truthy key recreates it. |
| `Preserve` | A `View` with scene `preserve` enabled and hide/show defaults for `onRemove`/`onRender`. It does not keep Svelte state alive after the component unmounts; use `KeepAlive` for that. |
| `Idle({ priority?, fallback?, children })` | Schedules the child snippet on the scene task queue; `priority` is `low` (default) or `high`. |
| `Suspense({ fallback?, children })` | Shows a snippet while enclosed `lazy()` components load. It does not track arbitrary promises started in effects; use Svelte's await handling for data and a Svelte error boundary for load failures. Autofocus inside pending content waits until it is revealed. |
| `lazy(() => import('./Page.svelte'))` | Returns a component with the loaded component's props and a `preload()` method. A wrapper shares the pending load and caches success. Failures are retried after 500 ms, 2 s, and 5 s; a later mount or preload can try again after final failure. Unmounting stops updates to that instance, not the import. |

`lazy()` does not choose a chunk format. Use a bundler target and loading strategy the host supports. On recognized native ESM fetch failures it can retry with a fresh URL; if the engine or CSP disallows runtime dynamic import, it reruns the supplied loader instead.

## Routing

```svelte
<script lang="ts">
  import { HashRouter, KeepAliveRoute, type RouteDefinition } from "svelte-tv-native/primitives/router";
  import Detail from "./Detail.svelte";
  import Home from "./Home.svelte";
  import Shell from "./Shell.svelte";

  const routes: RouteDefinition[] = [
    { path: "/", component: Shell, children: [
      { path: "", component: Home },
      KeepAliveRoute({ id: "title-detail", path: "titles/:id", component: Detail }),
    ] },
  ];
</script>

<HashRouter {routes}>
  {#snippet fallback()}
    <text>Screen not found</text>
  {/snippet}
</HashRouter>
```

- `HashRouter` uses a browser `Window` and URLs such as `#/titles/42`; without browser history, as in a NativeScript host, it behaves as an in-memory router. In a native host without browser history, use `MemoryRouter initial="/"`. `MemoryRouter` also accepts a `router` made with `createMemoryRouter()`; its caller owns that router's disposal. Both router components accept `routes`, `fallback`, and a `children(router)` snippet rendered alongside the outlet. Use `RouteOutlet` inside a router if you need to place the `routes` and `fallback` elsewhere in the tree.
- Route definitions take `path`, `component`, optional `id`, and optional `children`, `preload`, `keepAlive`, or `shouldDispose`. Nested paths are relative to their parent; use `path: ''` for an index child. The layout (`Shell` above) reads `children` from its `RouteProps` and places `{@render children?.()}` where the child should appear. The layout stays mounted while switching between its children. Each component receives the current `location`, the matched branch's `params` (including ancestor params), and `isAlive()`, which is false while a cached route is inactive. `preload` receives `{ location, params, isAlive }` on route entry or location change. It is not awaited; a rejected promise is logged as a warning.
- Back to a page that isn't kept alive rebuilds it and brings the viewer to the place they left: each row and column on the way selects and scrolls to where it was, a virtual list rebuilds its window around the item, and focus returns to the card. Content that loads late is followed as it arrives, until focus is back or the viewer presses a key. Leaving with focus outside the page, such as in a nav beside the outlet, forgets its place, and a new visit starts at the top. Each page renders inside a frame `<view>` that forwards focus to its first child. Transitions on a page's own top-level elements play as the router swaps pages: `<view in:fly={{ x: 120 }} out:fade>` around a page slides it in while the page it replaces fades out, and the leaving page takes no focus.
- A `KeepAliveRoute` restores its last focused descendant when available. Cached routes are keyed by definition `id` or full path pattern, not by each parameter value, and are disposed with the outlet. Give sibling definitions distinct IDs if they share a path. Use `removeKeepAliveRoute('title-detail')` from `svelte-tv-native/primitives/router` to discard a named entry so it mounts fresh on the next visit. Without an explicit `id`, pass the full path pattern. Use `isAlive()` to pause effects or guard callbacks that should run only while visible.
- Call `useRouter()`, `useLocation()`, or `useNavigate()` during component initialization under a router. `useLocation()` returns a getter for `{ pathname, search, hash, query, state, key }`, where `key` names the history entry: Back returns to the same key, and each new visit gets a new one. `navigate(path, { replace?, state? })` changes location; `navigate(number)` moves in history. In a hash router, browser history traversal is asynchronous, so the return value does not report whether a later history event was accepted. Moving before the first entry returns `false` without leaving it, so a Back handler can exit the app there instead. Navigating to the current path without `state` adds no entry, so a repeated press needs no extra Back. `href(path)` formats a link. `beforeLeave(callback)` registers a synchronous veto (`false`) and returns a disposer. The hash router can undo browser traversal within a sequence of router-managed entries without rewriting either entry. Traversal to entries outside that sequence (for example, a hash set outside the router) is not vetoable.
- Flat routes are supported without a layout. The matcher handles literal segments, `:param`, `:param?`, and terminal `*rest` splats. Optional params leave a matching required suffix in place and take precedence over a splat. There are no automatic links or form actions. In `query`, repeated keys keep the last value.

## Navigation

| API | Behavior |
| --- | --- |
| `Row`, `Column` | Move focus between children with Left/Right or Up/Down and scroll to keep the focused child in view. `scroll` is `auto` (default), `edge`, `always`, `center`, `bounded` or `none`; `selected` sets the starting child, `wrap` wraps at the ends, `plinko` carries the cross-axis index into the next child, and `onSelectedChanged(index, list, child, previous)` reports moves. `scrollToIndex(index, { noFocus })` on the node jumps. |
| `VirtualRow`, `VirtualColumn` | Take `each`, `displaySize`, and a `children(item, index)` snippet, and keep only a window of `displaySize` plus `bufferSize` items mounted. `onEndReached` with `onEndReachedThreshold` asks for more; `createInfiniteItems` pages a loader into `each`, keeps pages in the order they were asked for, fetches a failed page again before the next one, and `reset()`s for a new query without letting replies to the old one in. |
| `Grid`, `VirtualGrid` | Lay `items` or `each` out in `columns` and move by cell; `VirtualGrid` mounts `rows` plus `buffer` rows at a time. |
| `useMouse`, `useHold` | Focus or hover what the pointer is over, and tell a press from a hold. |
| `FocusStackProvider`, `createFocusStack` | Remember focus across overlays to return to it when they close. |

A list's `selected` names the child focus goes through, however focus got there. Calling `setFocus()` on a card several lists deep, autofocus, a pointer or a page returning from Back each select and scroll every list above it as the keys would have, so the next key moves from the card the viewer sees.

Pass `getKey={(item) => item.id}` to a virtual row, column, or grid if the data can reorder. Keys must be unique within the list. Focus follows the same item when the data changes and when Back rebuilds a page. If the key is missing, the closest available index is used; on Back, a late match can still recover focus until the viewer presses a key or leaves the route. For non-virtual shelves and cards, page memory can match an explicit `id` among siblings before falling back to position.

## Remote text entry

`RemoteTextEntry` is a modal editor with a D-pad keyboard, a caret, and Done and Cancel actions. Mount it to start editing the initial `value`; unmount it in `onSubmit(value)` or `onCancel()`. Back discards the draft. `mode="numeric"` still returns a string, so leading zeros survive. Use `masked` for a private entry and `maxLength` to limit input.

While the editor's focus scope is active, a physical keyboard can insert printable characters at the caret. Delete and physical Backspace erase the character before the caret. After a keyboard edit, Enter submits the draft; pressing a direction first restores OK's usual behavior of activating the focused key. Shortcut chords and keys from native HTML editing controls do not edit the draft; the focus scope's browser default policy still applies. TV Back still cancels, including remotes that report Backspace without `KeyboardEvent.code`.

```svelte
{#if enteringPin}
  <RemoteTextEntry x={600} y={390} label="PIN" mode="numeric" masked maxLength={4}
    {accessibility} onSubmit={submitPin} onCancel={() => { enteringPin = false; }} />
{/if}
```

Import `RemoteTextEntry` from `svelte-tv-native/primitives`. The optional `accessibility` bridge exposes the keys and a read-only draft to browser assistive technology without exposing a masked value. The panel defaults to 1120×592 scene units for text or 720×592 for numeric mode. Position it with `x` and `y`, size it with `width` and `height`, or put it in a `Portal` to draw above its source. The editor does not open a host IME.

## Vector images

Import an SVG with `?vector` and give the result to a `view` or `View`. A
non-null `vector` takes precedence over `src` and `texture`.

```svelte
<script lang="ts">
  import home from "./home.svg?vector";
</script>

<view vector={home} width={24} height={24} color={0xffffffff} />
```

`svelteTV()` includes the vector Vite plugin. If you configure the Svelte
compiler separately, add `vectorAssets()` from `svelte-tv-native/vite`. In a
TypeScript app, add `import "svelte-tv-native/vector-assets";` to an ambient
`.d.ts` file for the import types. The plugin emits plain JavaScript, so vectors
need no fetch, Canvas2D, or host SVG decoder on classic or native hosts.

Static artwork can use strokes, gradients, patterns, clips, masks, filters,
same-document `<use>` references, and embedded images. For SVG text, set
`svelteTV({ vector: { fontFiles: ["./fonts/Inter.ttf"], defaultFontFamily: "Inter" } })`
to outline text with local fonts at build time. System fonts are not used.

Filled paths use a small analytic rasterizer. More complex artwork includes the
CPU SVG backend in the bundle. Distribute its [notices and source information](../LICENSES/resvg-wasm-NOTICES.txt)
with apps that use it. The plugin rejects external references and active document
features such as scripts, animation, and `<foreignObject>`; it is an image
renderer, not an SVG document viewer.

`currentColor` and unspecified fill default to white so the view can tint an
icon. Use a white view color to keep the SVG's own colors. A vector fills its
quad by default; use `textureOptions.resizeMode` to fit its aspect ratio.
For generated paths, use `defineVector()` and `VectorOp` from `svelte-tv-native`.
Reuse the same object to share rasterized textures across views.

## Rendering and accessibility

| API | Behavior |
| --- | --- |
| `LazyRow` (`Lazy`) and `LazyColumn` | Take `each`, a `children(item, index)` snippet, `upCount`, and the corresponding navigation props. `buffer`, `delay`, `sync`, `eagerLoad`, and `noRefocus` tune loading. These grow a prefix of the list; use `VirtualRow`/`VirtualColumn` for a moving window. |
| `Image` | A `View` with `src`, optional `placeholder`, and optional `fallback` on failure. Requests and texture events depend on the backend. |
| `Marquee`, `MarqueeText` | Scroll overflowing text when `marquee` is true. Until `marquee` has held for 250 ms (or `delay`, if shorter), the text is one ellipsized line and nothing is measured, so focus moving across many titles stays cheap; each lap, the first counted from when `marquee` turned on, waits `delay`. `Marquee` clips to its view width while `marquee` is true and takes `textProps`; `MarqueeText` takes `clipWidth` directly. Animation requires the renderer's text measurement and animation support. |
| `BakedGradient` | Draws `linearGradient` running down, up, left or right from a strip baked once into a texture, which a TV GPU fills several times faster than the gradient shader. It draws what a `View` with that gradient and no colour of its own draws; `color` tints it as it tints any texture, so one white gradient can be shaded many ways without baking again. `dither` (default true) spreads the 8-bit rounding into noise instead of steps. Other angles and the DOM backend fall back to the shader. |
| `Border`, `borderBox(node, options?)` | `Border` renders a frame; `borderBox` installs a focus-driven frame on an `ElementNode` and returns `update()` and `destroy()` handles. |
| `FPSCounter`, `setupFPS({ renderer })`, `resetCounter()` | The counter reads renderer metrics. `setupFPS` binds listeners and returns their disposer; metrics depend on the backend. |
| `createSpriteMap(src, sprites)` | Creates named subtextures (`name`, `x`, `y`, `width`, `height`) on an initialized texture renderer. |
| `createBlurredImage(() => src, options?)` | Returns a reactive image URL getter with `loading` and `error`. It requires browser image and 2D canvas APIs, and cross-origin images must allow canvas pixel reads. |

Call `useAnnouncer({ focusDebounce?, focusChangeTimeout? })` to subscribe the singleton `Announcer` to focus changes, and `stopAnnouncer()` at teardown. Set `announce`, `title`, and `announceContext` on scene nodes; a path containing a node with `loading` suppresses its focus announcement. `Announcer.speak(text, { append?, notification? })` accepts strings, arrays, functions, promises, and `SpeechSynthesisUtterance` values. It returns a series handle when one is available; `Announcer.cancel()` cancels the current series. Use `lang` and `voice` to select speech output where the platform supports it.

Speech synthesis is optional: a host without the Web Speech API is silent by default. `Announcer.aria = true` writes to an assertive browser DOM live region instead; it requires a document and does not guarantee speech on every screen reader. A new announcement replaces the prior label; stopping the announcer does not remove that label.

Call `createSceneAccessibility()` to expose scene controls to browser assistive technology. Attach `bridge.describe(() => ({ role: "button", label, onActivate }))` to a scene control with `{@attach ...}` and call `bridge.destroy()` on teardown. The bridge mirrors scene focus without taking focus from a separate HTML input. Keep the scene's `onEnter` for remote input, and use the same action in `onActivate` for native button activation. Read-only `textbox` descriptors can expose a public `value` or use `masked: true` to omit it; `status` descriptors announce a change in `text`. Controls behind a modal scope or in a hidden retained subtree are excluded. The bridge does nothing on hosts without browser DOM controls. It is separate from `Announcer`; avoid announcing the same focus change through both channels.
