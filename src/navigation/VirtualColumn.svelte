<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->

<script lang="ts" generics="T">
  import Virtual from './Virtual.svelte';
  import type { VirtualProps } from './types.js';

  let props: VirtualProps<T> = $props();
</script>

<Virtual {...props} axis="y" />
