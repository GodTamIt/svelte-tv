<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import Visible from "../../src/primitives/Visible.svelte";
  import View from "../../src/View.svelte";

  let shown = $state(true);
  let late = $state(false);
  export function show(next: boolean) { shown = next; }
  export function reveal() { late = true; }
</script>

<View id="outside" autofocus />
<Visible when={shown}>
  <View id="inner" />
  {#if late}<View id="late" autofocus />{/if}
</Visible>
