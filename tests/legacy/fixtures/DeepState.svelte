<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import { untrack } from "svelte";

  let { array }: { array: boolean } = $props();
  let value = $state(untrack(() => array) ? [1] : { count: 1 });

  export function increment() {
    if (Array.isArray(value)) value[0]++;
    else value.count++;
  }
</script>

<p id="deep-state">{Array.isArray(value) ? value[0] : value.count}</p>
