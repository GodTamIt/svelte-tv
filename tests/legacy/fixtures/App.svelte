<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import Forward from "./Forward.svelte";

  let props = $state.raw({
    first: "before",
    winner: "from first spread",
    label: "from spread",
    optional: undefined as string | undefined,
  });
  let count = $state(0);

  export function replaceProps() {
    props = { first: "after", winner: "updated", label: "also updated", optional: "present" };
  }
</script>

<Forward {...props} {...{ winner: "from last spread" }} label="explicit" bind:count />
<output id="parent-count">{count}</output>
