<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts">
  import { setContext, untrack, type Snippet } from "svelte";
  import { provideShown } from "./shown.js";
  import { suspenseContext } from "./suspenseContext.js";

  let { fallback, children }: { fallback?: Snippet; children: Snippet } = $props();
  let pendingCount = $state.raw(0);
  provideShown(() => pendingCount === 0);

  setContext(suspenseContext, () => {
    untrack(() => { pendingCount++; });
    return () => { untrack(() => { pendingCount--; }); };
  });
</script>

<svelte:boundary>
  {#snippet pending()}
    {@render fallback?.()}
  {/snippet}
  <view _sceneProps={{ _suspendAutofocus: pendingCount > 0 }} hidden={pendingCount > 0} skipFocus={pendingCount > 0} forwardFocus={0}>
    {@render children()}
  </view>
  {#if pendingCount > 0}
    {@render fallback?.()}
  {/if}
</svelte:boundary>
