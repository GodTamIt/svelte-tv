<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script module lang="ts">
  const reveals: Record<string, () => void> = {};
  export function reveal(path: string) { reveals[path]?.(); }
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import View from "../../src/View.svelte";
  import type { RouteProps } from "../../src/primitives/routerState.js";

  let { location }: RouteProps = $props();
  const path = untrack(() => location.pathname);
  let ready = $state(false);
  reveals[path] = () => { ready = true; };
</script>

<View id={path} forwardFocus={0}>
  <View id={`${path}:first`} autofocus />
  {#if ready}<View id={`${path}:late`} autofocus />{/if}
</View>
