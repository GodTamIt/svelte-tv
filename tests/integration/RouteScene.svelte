<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from "svelte";
  import { View, useFocusManager, type KeyEventTarget } from "svelte-tv-native";
  import { HashRouter, KeepAliveRoute, MemoryRouter, type RouteDefinition, type Router } from "svelte-tv-native/primitives/router";
  import RoutePage from "./RoutePage.svelte";

  let { keys, router, ready }: { keys: KeyEventTarget; router?: Router; ready?: (router: Router) => void } = $props();
  useFocusManager(undefined, untrack(() => keys));
  let open = $state(true);
  const routes: RouteDefinition[] = [
    KeepAliveRoute({ path: "/titles/:item", component: RoutePage }),
    { path: "/settings", component: RoutePage },
  ];

  export function close() { open = false; }
</script>

{#snippet fallback()}
  <View id="not-found" autofocus />
{/snippet}

{#snippet capture(current: Router)}
  <View onCreate={() => ready?.(current)} skipFocus />
{/snippet}

{#if open}
  {#if router}
    <MemoryRouter {router} {routes} {fallback} />
  {:else}
    <HashRouter {routes} {fallback} children={capture} />
  {/if}
{/if}
