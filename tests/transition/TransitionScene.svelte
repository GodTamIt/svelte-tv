<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import { fade, fly } from "../../src/transition/index.js";

  let { shown = false }: { shown?: boolean } = $props();
  let outer = $state(true);
  let inner = $state(true);
  export function show(next: boolean) { shown = next; }
  export function nest(nextOuter: boolean, nextInner = inner) { outer = nextOuter; inner = nextInner; }
</script>

{#if shown}
  <view id="both" x={10} alpha={0.8} transition:fade={{ duration: 100 }} />
  <view id="pair" x={20} in:fly={{ x: 50, duration: 100 }} out:fade={{ duration: 100 }} />
{/if}
{#if outer}
  <view id="outer">
    {#if inner}
      <view id="local" out:fade={{ duration: 100 }} />
      <view id="global" out:fade|global={{ duration: 100 }} />
    {/if}
  </view>
{/if}
