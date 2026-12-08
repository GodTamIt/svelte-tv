# Scene architecture

Svelte TV compiles a Svelte component tree for `svelte-tv-native/renderer`. The Svelte runtime reconciles fragments, anchors and keyed blocks directly against scene nodes. `View` and `Text` forward values on that path: numbers, style objects and callbacks are not serialized to HTML attributes. The WebGL path uses a canvas, not a shadow DOM tree. The HTML backend is a separate fallback for hosts without usable WebGL.

## Work ownership

| Layer | Owns |
| --- | --- |
| `src/renderer.ts` | Svelte fragments, comment anchors, prop writes and keyed node identity. Comment anchors never participate in focus or flex layout. |
| `src/core/elementNode.ts` | Logical tree, authored props, deferred removals, TV flex layout and focus requests. Changes that affect layout must settle before focus and draw. |
| `src/core/focusManager.ts` and `src/navigation/` | Tree-scoped remote dispatch, selection, focus stacks and scroll anchoring. The virtual row, column and grid mount windows, not the whole data set. |
| `src/engine/` | The flat WebGL node store, dirty-bit propagation, animation, traversal/culling, pooled draw ops, SDF glyph batches, and texture decode/upload scheduling. |

The engine builds from source with the scene, not from a separate npm dependency. On iOS and tvOS, Vite bundles it into `dist/native/gallery.cjs`. The [NativeScript host](../hosts/nativescript/) binds the native canvas before loading that bundle. Host-local adapters connect canvas, input and app lifecycle events to the scene.

Ordinary transform and color props write to CPU-side renderer state. The backend combines dirty writes into its next draw; they do not each issue a GPU upload. Text measured during the WebGL walk can invalidate layout before the draw, so that frame may require another walk. Static scenes do not need animation frames, though the renderer can still wake for maintenance or texture work.

## Texture policy

The WebGL backend prioritizes visible textures ahead of its bounds margin. The margin lets a nearby item start loading before it scrolls into view. It also limits how much offscreen work can be outstanding. Once outside the margin, textures nobody wants are skipped if they have not started; a decode already in flight can still finish and have its result discarded. Textures that have completed can stay cached for reuse. Immediate cancellation of every offscreen network request or decode is not a framework guarantee.

Vector rasters need a composed world transform. For vectors, `textureOptions.preload` keeps the raster wanted once the node has entered the bounds margin; it does not make a new offscreen vector or a culled subtree rasterize early.

On a constrained target, tune `boundsMargin`, `imageDecodeConcurrency`, and `textureProcessingTimeLimit` together in `createRenderer` options. A smaller margin, fewer simultaneous decodes and a shorter upload budget reduce contention but can delay artwork. One large upload can exceed the time budget by itself, so prefer assets close to their displayed resolution. During tweens the backend limits uploads to one per frame and defers large ones temporarily.

## Context loss

The WebGL backend does not restore a lost context. A GPU reset, a driver update or a WebView's GPU process exiting stops drawing for good, and `scene.renderer` emits `contextLost`. Listen for it and reload the page, or destroy and rebuild the scene; the [gallery's browser entry](../examples/gallery/src/browser.ts) reloads. The HTML backend has no context to lose.

## Measuring changes

Use the [testing guide](testing.md) for painted smoke and performance workloads. Check idle frame activity separately from key repeat and scrolling. A desktop browser can expose redundant walks, unbounded windows, or unexpected offscreen requests; it does not establish GPU timing, heap behavior, or input-to-paint latency on a particular TV. A comparison against another framework needs the same backend, content, renderer settings, key cadence, and hardware.
