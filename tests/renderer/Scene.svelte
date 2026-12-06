<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import View from "../../src/View.svelte";
  import Text from "../../src/Text.svelte";
  import type { ElementNode } from "../../src/core/elementNode.js";
  import type { KeyHandler } from "../../src/core/focusKeyTypes.js";

  let { onNative, onView, onText }: { onNative: KeyHandler; onView: KeyHandler; onText: (node: ElementNode) => void } = $props();
  let view = $state.raw<ElementNode>();
  let rows = $state.raw(["a", "b", "c"]);
  let label = $state.raw("first");
  let width = $state.raw<number | undefined>(120);

  export function update(nextRows: string[], nextLabel: string, nextWidth?: number) {
    rows = nextRows;
    label = nextLabel;
    width = nextWidth;
  }

  export function ref() { return view; }
</script>

<View id="wrapper" width={width} style={{ height: 72 }} bind:ref={view} onEnter={onView}>
  <view id="native" onEnter={function (this: ElementNode, ...args: Parameters<KeyHandler>) {
    return onNative.apply(this, args);
  }} />
  {#each rows as id (id)}
    <view {id} />
  {/each}
  <Text id="caption" ref={onText}>before {label}{#if width}!{/if}</Text>
  <Text id="explicit" text={label} />
</View>
