<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts" generics="T">
  import LazyList from "./LazyList.svelte";
  import type { LazyProps } from "./lazyTypes.js";

  let props: LazyProps<T> = $props();
</script>

<LazyList {...props} vertical />
