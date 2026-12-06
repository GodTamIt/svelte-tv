<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts">
  import { onDestroy, setContext, untrack } from "svelte";
  import RouteOutlet from "./RouteOutlet.svelte";
  import { createMemoryRouter, routerContext, type Router, type RouterProps } from "./routerState.js";

  let { routes, children, fallback, initial, router: supplied }: RouterProps & { initial?: string; router?: Router } = $props();
  const router = setContext(routerContext, untrack(() => supplied ?? createMemoryRouter(initial)));
  if (!untrack(() => supplied)) onDestroy(router.destroy);
</script>

{@render children?.(router)}
<RouteOutlet {routes} {fallback} />
