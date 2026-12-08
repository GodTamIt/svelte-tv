# Inspect a TV scene

Import `svelte-tv-native/devtools` in development code. It reads the Svelte TV scene and focus manager, not a Svelte component ownership tree. You don’t need a browser extension, a compiler transform, or a console global.

## Scene snapshots

Pass an `ElementNode` (for example, the node from a `View`’s `onCreate`) to `snapshotScene`. Use the root of the subtree you want to inspect. In a Svelte component:

```svelte
<script lang="ts">
  import { View, type ElementNode } from 'svelte-tv-native';
  import { snapshotScene } from 'svelte-tv-native/devtools';

  let scene: ElementNode | undefined;

  function inspectScene() {
    if (scene) console.log(JSON.stringify(snapshotScene(scene), null, 2));
    return true;
  }
</script>

<View id="menu" autofocus onCreate={(node) => { scene = node; }} onEnter={inspectScene} />
```

Snapshots preserve child order, including text nodes and text fragments, and skip repeated node references. Bounds are node-local renderer values, not transformed screen coordinates; unavailable values are `null`. The snapshot includes IDs, optional `componentName`/`componentLocation` metadata already on the node, states, layout, and focus flags. It omits text content, URLs, arbitrary props, renderer objects, and callbacks. Keep IDs, component metadata, and state names free of sensitive values before sharing a snapshot.

## Focus diagnostics

`getFocusDiagnostics()` returns the published active node and the key-dispatch path (focused node first). These can differ when a custom focus publisher is in use. Each summary includes the selected index and whether focus forwards to an index or a handler; no handlers are invoked. In Svelte, `let focus = $derived(getFocusDiagnostics())` updates when the active node or path changes; it does not subscribe to geometry or arbitrary state changes.

History is a copy of the focus manager’s existing development history (up to 50 transitions). To start collecting it, set `Config.focusHistoryDebug` to a positive number in development; that setting also enables the core’s console logging. Snapshots include only mapped action names, not raw key input.

## DOM locator

If the renderer links inspector elements to scene nodes, pass an `HTMLElement` to `findSceneNode`. It returns the closest linked node or `null`, so a nested event target also works:

```ts
import { findSceneNode, snapshotScene } from 'svelte-tv-native/devtools';

function inspectEvent(event: MouseEvent) {
  if (!(event.target instanceof HTMLElement)) return;
  const node = findSceneNode(event.target);
  if (node) console.log(snapshotScene(node));
}
```

This uses the existing DOM inspector link rather than installing a listener or performing coordinate hit testing. For a canvas without inspector DOM elements, use a scene node directly.
