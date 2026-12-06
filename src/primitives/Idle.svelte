<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { scheduleTask } from '../tasks.js';

  let { children, fallback, priority = 'low' }: {
    children: Snippet;
    fallback?: Snippet;
    priority?: 'high' | 'low';
  } = $props();
  let ready = $state.raw(false);

  $effect(() => {
    if (ready) return;
    return scheduleTask(() => { ready = true; }, priority);
  });
</script>

{#if ready}
  {@render children()}
{:else}
  {@render fallback?.()}
{/if}
