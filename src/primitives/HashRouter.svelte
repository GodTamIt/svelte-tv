<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts">
  import { onDestroy, setContext } from 'svelte';
  import RouteOutlet from './RouteOutlet.svelte';
  import { createHashRouter, routerContext, type RouterProps } from './routerState.js';

  let { routes, children, fallback }: RouterProps = $props();
  const router = setContext(routerContext, createHashRouter());
  onDestroy(router.destroy);
</script>

{@render children?.(router)}
<RouteOutlet {routes} {fallback} />
