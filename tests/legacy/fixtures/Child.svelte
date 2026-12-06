<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  let { first, winner, label, optional }: {
    first: string;
    winner: string;
    label: string;
    optional: string | undefined;
  } = $props();
</script>

<output id="child">{first} / {winner} / {label} / {optional ?? "missing"}</output>
