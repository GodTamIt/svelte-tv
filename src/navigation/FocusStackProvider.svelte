<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->

<script lang="ts">
  import type { Snippet } from "svelte";
  import { provideFocusStack } from "./createFocusStack.js";

  let { children }: { children: Snippet } = $props();
  provideFocusStack();
</script>

{@render children()}
