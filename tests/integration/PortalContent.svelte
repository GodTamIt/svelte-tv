<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  import { createContext } from "svelte";

  export const [readContent, setContent] = createContext<() => number>();
</script>

<script lang="ts">
  import { onDestroy } from "svelte";
  import { View } from "svelte-tv-native";

  let { dispose }: { dispose: () => void } = $props();
  const width = readContent();
  onDestroy(() => dispose());
</script>

<View id="overlay-content" width={width()} />
