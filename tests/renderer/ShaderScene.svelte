<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import View from "../../src/View.svelte";

  const fade = { colors: [0x223344ff, 0x22334400], angle: 0, stops: [0, 1] };
  const radial = { colors: fade.colors, stops: fade.stops, w: 80, h: 60, pivot: [0.5, 0.5] as [number, number] };
  let open = $state(false);
  let mounted = $state(true);
  const gradient = $derived(open ? undefined : fade);

  export function setOpen(value: boolean) { open = value; }
  export function setMounted(value: boolean) { mounted = value; }
</script>

{#if mounted}
  <View id="solid" width={80} height={60} color={0x223344ff} linearGradient={gradient} />
  <View id="explicit" linearGradient={gradient} />
  <View id="radial" linearGradient={gradient} radialGradient={radial} />
{/if}
