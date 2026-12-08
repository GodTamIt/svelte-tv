<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Idle, KeepAlive, MemoryRouter, Portal, Suspense, Visible, type Router } from "svelte-tv-native/primitives";
  import type { Component } from "svelte";
  import type { RouteDefinition } from "../../src/primitives/routerState.js";

  let { router, routes, loaded: Loaded }: { router: Router; routes: RouteDefinition[]; loaded: Component } = $props();
  let visible = $state.raw(false);
  let cached = $state.raw(false);
  let destination = $state.raw("target");

  export function movePortal(mount: string) { destination = mount; }

  export function update(show: boolean) {
    visible = cached = show;
  }
</script>

<view id="target" />
<view id="another-target" />
<view id="origin">
  {#if visible}
    <Portal mount={destination}><view id="ported" width={40} height={40} /></Portal>
  {/if}
  <Visible when={visible}><view id="retained" width={40} height={40} /></Visible>
  {#if cached}
    <KeepAlive id="persistent"><view id="cached-child" width={40} height={40} /></KeepAlive>
  {/if}
</view>
<Idle>
  {#snippet fallback()}<view id="waiting" />{/snippet}
  <view id="idle" />
</Idle>
<Suspense>
  {#snippet fallback()}<view id="loading" />{/snippet}
  <Loaded />
</Suspense>
<MemoryRouter {router} {routes} />
