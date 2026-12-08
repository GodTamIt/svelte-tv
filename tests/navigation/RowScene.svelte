<!-- SPDX-License-Identifier: Apache-2.0 -->

<script lang="ts">
  import { untrack } from "svelte";
  import { Row, View, useFocusManager, useMouse, type ElementNode, type KeyEventTarget, type OnSelectedChanged } from "svelte-tv-native";

  let { keys, ref, wrap = false, mouse = false, onSelectedChanged }: {
    keys: KeyEventTarget;
    ref: (element: ElementNode) => void;
    wrap?: boolean;
    mouse?: boolean;
    onSelectedChanged?: OnSelectedChanged;
  } = $props();

  let items = $state.raw(Array.from({ length: 10 }, (_, id) => ({ id })));
  useFocusManager(undefined, untrack(() => keys));
  if (untrack(() => mouse)) useMouse(undefined, 0);

  // New objects under a keyed each rebuild every item, as a refetch does.
  export function refetch() {
    items = items.map(({ id }) => ({ id: id + 100 }));
  }
</script>

<View width={1920} height={1080}>
  <Row {ref} autofocus width={1920} height={100} {wrap} {onSelectedChanged}>
    {#each items as item (item)}
      <View id={`item-${item.id}`} width={300} height={100} onEnter={() => true} />
    {/each}
  </Row>
</View>
