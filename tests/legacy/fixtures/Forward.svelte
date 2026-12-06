<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import Child from "./Child.svelte";

  let { count = $bindable(), ...rest }: {
    count: number;
    first: string;
    winner: string;
    label: string;
    optional: string | undefined;
  } = $props();
</script>

<Child {...rest} />
<output id="rest-keys">{Object.keys(rest).sort().join(",")}</output>
<button onclick={() => count++}>{count}</button>
