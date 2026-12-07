<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script module lang="ts">
  export const virtualSettings = {
    keyed: false,
    items: Array.from({ length: 100 }, (_, item) => item) as readonly number[],
  };
  let deliver: (items: readonly number[]) => void;
  export function loadItems(items: readonly number[]) { deliver(items); }
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import { VirtualRow, View } from "sveltetv";
  import type { RouteProps } from "sveltetv/primitives/router";

  let { location }: RouteProps = $props();
  const path = untrack(() => location.pathname);
  let items = $state.raw(virtualSettings.items);
  deliver = (next) => { items = next; };
  const getKey = virtualSettings.keyed ? (item: number) => `item-${item}` : undefined;
</script>

<VirtualRow id={`${path}:row`} autofocus each={items} {getKey} displaySize={5} width={1920} height={200}>
  {#snippet children(item)}
    <View id={`${path}:item-${item}`} width={300} height={200} />
  {/snippet}
</VirtualRow>
