# Scene framework

- Keep Svelte's fragment and comment anchors in `renderer.ts`, outside `ElementNode.children`. Focus traversal, flex layout and selection indices count real scene nodes.
- Preserve an `ElementNode` when Svelte moves a keyed child. Its renderer parent, draw order, logical siblings and focus identity must agree after the move.
- Keep `View` and `Text` prop forwarding on the scene path. Svelte's DOM spread handling can serialize a style object or discard the boolean returned by a key handler.
- `SceneProps` (`sceneProps.svelte.ts`) writes a View's or Text's props to its node one at a time, as each changes. Don't copy or spread their props on a change: through the rest-props proxy that cost a TV some 65 µs a View.
- Svelte compiles every `on*` attribute into a listener that drops its return value, and rejects transition directives under a custom renderer. `scenePreprocess()` (`build/sceneMarkup.js`) renames the handlers on `view`, `text` and `node` to the `scene-` prefix that `renderer.ts` strips, and rewrites the directives to `scene-transition-*` attributes; change both together.
- `transition/runtime.ts` reads Svelte's internal effect tree. Svelte is pinned to one version for this; re-run `tests/transition/` on every Svelte update.
- Fire `onRemove` and `onRender` only when a node leaves or rejoins a parent, never on a keyed move within one.
- Content kept mounted but hidden (`KeepAlive`, `Visible`, `Suspense`, an outroing node) sets `_suspendAutofocus`, so late data there can't take focus from what's on screen, and focus already inside moves out. They also provide `useShown()` for content rendered elsewhere, such as a `Portal`'s.
- A list's `selected` names the child focus goes through. `setFocus` updates it on every list above its target, and the post-mutation pass follows the focused child when items move. A virtual list writes `selected` in the flush that shifts its children, never ahead of them.
- Each routed page that isn't kept alive renders in a frame `<view>` straight in the branch that adds and removes it, so its own transitions stay local and Back can restore it (`primitives/pageMemory.ts`).
- Treat `createRenderer()` as the owner of one active stage. Await `scene.destroy()` before starting another; unregister input, animation and idle callbacks on teardown.
- Keep reactive objects and arrays in `$state.raw` and replace them on update. The oldest supported browser has no `Proxy`; see [the exact legacy constraints](legacy/README.md) before changing public props.
- Keep browser globals out of scene-module initialization. NativeScript binds its platform before loading the scene; Node tests compile Svelte client effects without installing a document.
- Test a renderer change with both `tests/renderer/` and a painted gallery. A mock graph can have the right sibling order while real backend nodes still draw in the old order.
