<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { View } from "svelte-tv-native";
  import { lazy, Suspense } from "svelte-tv-native/primitives";

  let { first, second }: {
    first: () => Promise<{ default: typeof View }>;
    second: () => Promise<{ default: typeof View }>;
  } = $props();
  const First = lazy(() => first());
  const Second = lazy(() => second());
  let open = $state(true);
  let showSecond = $state(true);

  export function discardSecond() { showSecond = false; }
  export function show(value: boolean) { open = value; }
</script>

{#if open}
  <Suspense>
    {#snippet fallback()}
      <View id="pending" autofocus />
    {/snippet}
    <View id="dashboard">
      <First id="first" autofocus />
      {#if showSecond}<Second id="second" />{/if}
    </View>
  </Suspense>
{/if}
