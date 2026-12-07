<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts">
  import type { Snippet } from "svelte";
  let { children }: { children: Snippet } = $props();
</script>

{@render children()}
