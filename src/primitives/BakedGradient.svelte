<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import View from "../View.svelte";
  import type { ViewProps } from "../elements.js";
  import type { NewOmit } from "../core/intrinsicTypes.js";
  import { gradientStrip, tintedGradient, type LinearGradientValue } from "./bakedGradient.js";

  type Props = NewOmit<ViewProps, "linearGradient" | "children" | "texture" | "src"> & {
    width: number;
    height: number;
    linearGradient: LinearGradientValue;
    /** Spread the 8-bit rounding into noise rather than steps. */
    dither?: boolean;
  };

  /**
   * `linearGradient` drawn from a baked strip, for a large gradient running along
   * an axis. It draws what a `View` with that gradient and no colour of its own
   * draws; `color` tints the strip as it tints any texture, so one white gradient
   * can be shaded many ways without baking again. Any other angle, or a backend
   * without textures, falls back to the gradient shader.
   */
  let { width, height, linearGradient, dither = true, color, alpha = 1, ...props }: Props = $props();
  const strip = $derived(gradientStrip(linearGradient, width, height, dither));
  const tint = $derived(typeof color === "number" ? color : 0xffffffff);
  const shaded = $derived.by(() => {
    const gradient = tint === 0xffffffff ? linearGradient : tintedGradient(linearGradient, tint);
    return { colors: gradient.colors, angle: gradient.angle ?? 0, stops: gradient.stops ?? [] };
  });
</script>

{#if strip}
  <View {width} {height} {alpha} skipFocus {...props}>
    {#if strip.texture}
      <!-- Scene nodes, not Views: a new tint or strip then writes the one prop to
           each tile rather than forwarding every prop of a hundred tiles again. -->
      {#each strip.tiles as tile, index (index)}
        <view x={tile.x} y={tile.y} width={tile.width} height={tile.height} texture={strip.texture} color={tint} skipFocus></view>
      {/each}
    {/if}
  </View>
{:else}
  <View {width} {height} linearGradient={shaded}
    alpha={alpha * (tint & 0xff) / 255} skipFocus {...props} />
{/if}
