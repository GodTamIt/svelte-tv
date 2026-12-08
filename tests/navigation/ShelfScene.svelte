<!-- SPDX-License-Identifier: Apache-2.0 -->

<script lang="ts">
  import { untrack } from "svelte";
  import { Column, Grid, Row, View, useFocusManager, type KeyEventTarget } from "svelte-tv-native";

  let { keys }: { keys: KeyEventTarget } = $props();
  useFocusManager(undefined, untrack(() => keys));
  const rows = Array.from({ length: 8 }, (_, row) => row);
  const cards = Array.from({ length: 12 }, (_, card) => card);
  const cells = Array.from({ length: 16 }, (_, cell) => cell);
</script>

<View width={1920} height={1080}>
  <Column id="shelves" autofocus width={1920} height={1080} scroll="always">
    {#each rows as row (row)}
      <Row id={`row-${row}`} width={1920} height={200} scroll="always">
        {#each cards as card (card)}
          <View id={`card-${row}-${card}`} width={300} height={200} />
        {/each}
      </Row>
    {/each}
    <Grid id="grid" items={cells} columns={4} itemWidth={300} itemHeight={200}>
      {#snippet children({ index, x, y, width, height })}
        <View id={`cell-${index}`} {x} {y} {width} {height} />
      {/snippet}
    </Grid>
  </Column>
</View>
