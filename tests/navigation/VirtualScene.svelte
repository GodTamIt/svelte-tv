<!-- SPDX-License-Identifier: Apache-2.0 -->

<script lang="ts">
  import { untrack } from "svelte";
  import {
    View, VirtualColumn, VirtualGrid, VirtualRow, useFocusManager,
    type ElementNode, type KeyEventTarget, type OnSelectedChanged,
  } from "svelte-tv-native";

  let { kind, keys, ref, onEndReached, onSelectedChanged, wrap = false, keyed = false, initial }: {
    kind: "row" | "column" | "grid";
    keys: KeyEventTarget;
    ref: (element: ElementNode) => void;
    onEndReached?: () => void;
    onSelectedChanged?: OnSelectedChanged;
    wrap?: boolean;
    keyed?: boolean;
    initial?: number;
  } = $props();

  let items = $state.raw(range(20));
  let cellWidth = $state(200);
  let selected = $state<number>();
  const selection = $derived(selected ?? initial);
  const itemKey = (item: number) => item;
  const getKey = $derived(keyed ? itemKey : undefined);
  useFocusManager(undefined, untrack(() => keys));

  function range(length: number) {
    return Array.from({ length }, (_, index) => index);
  }

  export function setCount(count: number) {
    items = range(count);
  }

  export function setItems(next: number[]) {
    items = next;
  }

  export function select(index: number) {
    selected = index;
  }

  export function resizeCells(width: number) {
    cellWidth = width;
  }
</script>

{#snippet cell(item: number, index: number)}
  <View id={`cell-${index}`} data={{ item }} width={cellWidth} height={100} forwardFocus={keyed ? 0 : undefined}>
    {#if keyed}
      <View id={`leaf-${item}`} />
      <View id={`alt-${item}`} />
    {/if}
  </View>
{/snippet}

<View width={1920} height={1080}>
  {#if kind === "grid"}
    <VirtualGrid {ref} autofocus y={40} width={700} columns={3} rows={2} buffer={1}
      each={items} {getKey} selected={selection} {onEndReached} {onSelectedChanged} children={cell} />
  {:else if kind === "row"}
    <VirtualRow {ref} autofocus x={50} displaySize={4} each={items} {getKey} {wrap}
      selected={selection} {onEndReached} onEndReachedThreshold={2} {onSelectedChanged} children={cell} />
  {:else}
    <VirtualColumn {ref} autofocus y={40} displaySize={4} each={items} {getKey}
      selected={selection} {onSelectedChanged} children={cell} />
  {/if}
</View>
