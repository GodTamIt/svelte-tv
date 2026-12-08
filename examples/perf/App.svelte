<!-- SPDX-License-Identifier: Apache-2.0 -->

<script lang="ts">
  import { View, VirtualGrid, VirtualRow, type ElementNode, type NodeStyles } from "svelte-tv-native";

  let { columns, gridItems, rowItems, textures, refs, onLayout }: {
    columns: number;
    gridItems: readonly number[];
    rowItems: readonly number[];
    textures: boolean;
    refs: Record<"grid" | "row", (node: ElementNode) => void>;
    onLayout: (name: "grid" | "row") => void;
  } = $props();

  const gridStyle: NodeStyles = { width: 1600, gap: 8 };
  const rowStyle: NodeStyles = { gap: 8 };
  const colors = [0x29485bff, 0x335850ff, 0x484069ff, 0x725448ff];
</script>

{#snippet tile(list: "grid" | "row", item: number, width: number, height: number)}
  <View id={`${list}-${item}`} style={{ width, height, color: colors[item % colors.length], $focus: { color: 0xe9c46aff } }}>
    <View style={{ x: 8, y: height - 16, width: 24 + item % 64, height: 8, color: 0xffffff80 }} />
    {#if textures}
      <View src={`/${list}-art.svg?tile=${item}`} style={{ x: 8, y: 8, width: 32, height: 24 }} />
    {/if}
  </View>
{/snippet}

{#if textures}
  <View id="texture-control" src="/grid-art.svg?control" style={{ x: 10000, y: 10000, width: 32, height: 24 }} />
{/if}

<View style={{ x: 160, y: 56, width: 1600, height: 736, clipping: true }}>
  <VirtualGrid each={gridItems} {columns} rows={5} buffer={2} ref={refs.grid}
    style={gridStyle} onLayout={() => onLayout("grid")}>
    {#snippet children(item)}
      {@render tile("grid", item, 152, 136)}
    {/snippet}
  </VirtualGrid>
</View>

<View style={{ x: 160, y: 832, width: 1600, height: 160, clipping: true }}>
  <VirtualRow each={rowItems} displaySize={8} bufferSize={3} scroll="always" ref={refs.row}
    style={rowStyle} onLayout={() => onLayout("row")}>
    {#snippet children(item)}
      {@render tile("row", item, 192, 152)}
    {/snippet}
  </VirtualRow>
</View>
