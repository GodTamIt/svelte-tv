<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts" generics="T">
  import type { Snippet } from "svelte";
  import { untrack } from "svelte";
  import { provideShown } from "./shown.js";

  let { when, keyed = false, children }: {
    when: T | undefined | null | false;
    keyed?: boolean;
    children: Snippet;
  } = $props();
  let mounted = $state.raw(untrack(() => !!when));
  provideShown(() => !!when);

  $effect.pre(() => {
    if (when) mounted = true;
  });
</script>

{#if keyed}
  {#if when}
    {#key when}
      {@render children()}
    {/key}
  {/if}
{:else if mounted}
  <view _sceneProps={{ _suspendAutofocus: !when }} hidden={!when} skipFocus={!when} forwardFocus={0}>
    {@render children()}
  </view>
{/if}
