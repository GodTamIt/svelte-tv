<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import type { ElementNode } from '../../src/core/elementNode.js';

  type Ref = (node: ElementNode) => void;
  let { capture }: { capture?: Ref } = $props();
  let order = $state.raw(['view', 'text']);
  let bound = $state.raw<ElementNode | null>(null);

  export function reorder() { order = ['text', 'view']; }
  export function setRef(next?: Ref) { capture = next; }
  export function boundNode() { return bound; }
</script>

<view>
  {#each order as id (id)}
    {#if id === 'view'}
      <view {id} ref={capture} />
    {:else}
      <text {id} ref={capture} bind:this={bound}>caption</text>
    {/if}
  {/each}
</view>
