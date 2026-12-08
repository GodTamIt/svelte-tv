<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from "svelte";
  import { Row, View, useFocusManager, type ElementNode, type KeyEventTarget } from "svelte-tv-native";
  import { Visible } from "svelte-tv-native/primitives";

  let { keys, onDestroy, onEnter }: {
    keys: KeyEventTarget;
    onDestroy?: (node: ElementNode) => Promise<void> | void;
    onEnter?: (id: string) => void;
  } = $props();
  useFocusManager(undefined, untrack(() => keys));
  let items = $state.raw([0, 1, 2, 3]);
  let shown = $state(true);
  export function set(next: number[]) { items = next; }
  export function show(next: boolean) { shown = next; }
</script>

<Row id="row" autofocus width={1920} height={100}>
  {#each items as item (item)}
    <View id={`item-${item}`} width={300} height={100} onDestroy={item === 1 ? onDestroy : undefined}
      onEnter={() => { onEnter?.(`item-${item}`); return true; }} />
  {/each}
  <Visible when={shown}>
    <View id="optional" width={300} height={100} onEnter={() => { onEnter?.("optional"); return true; }} />
  </Visible>
</Row>
