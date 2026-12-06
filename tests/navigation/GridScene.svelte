<!-- SPDX-License-Identifier: BSD-2-Clause -->

<script lang="ts">
  import { untrack } from "svelte";
  import { Grid, View, useFocusManager, type ElementNode, type KeyEventTarget } from "svelte-tv";

  let { keys, ref, looping, selected, onSelectedChanged }: {
    keys: KeyEventTarget;
    ref: (element: ElementNode) => void;
    looping?: boolean;
    selected?: number;
    onSelectedChanged?: (index: number, grid: ElementNode, element?: ElementNode) => void;
  } = $props();

  const items = Array.from({ length: 11 }, (_, index) => index);
  const skipped = [1, 3, 4, 6, 10];
  useFocusManager(undefined, untrack(() => keys));
</script>

<View width={1920} height={1080}>
  <Grid {items} {ref} {looping} {selected} {onSelectedChanged} autofocus columns={4} itemHeight={100}>
    {#snippet children({ item, width, height, x, y })}
      <View id={`cell-${item}`} {width} {height} {x} {y} skipFocus={skipped.includes(item)} />
    {/snippet}
  </Grid>
</View>
