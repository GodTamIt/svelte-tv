<!-- SPDX-License-Identifier: Apache-2.0 -->

<script lang="ts">
  import { View, Text, Row, type ElementNode, type NodeStyles } from "svelte-tv-native";
  import { FocusScope, type SceneAccessibility } from "svelte-tv-native/primitives";
  import sunCourt from "./sun-court.svg?vector";

  let { accessibility, onClose }: { accessibility: SceneAccessibility; onClose: () => void } = $props();

  const bg = 0x07080bff, surface = 0x171a1eff, ink = 0xf4f5f1ff;
  const muted = 0xabb0b1ff, line = 0x303437ff, lime = 0xd4ff5aff;
  const stock = 0xefc6a4ff, grid = 0xd8a988ff, annotation = 0x754c3dff;
  const proofs = [
    { size: 24, name: "Cinder", tint: 0xf2c096ff, print: 0x543129ff },
    { size: 56, name: "Tidal", tint: 0xa5cec4ff, print: 0x284c4bff },
    { size: 112, name: "Dusk", tint: 0xbabde0ff, print: 0x3c405bff },
  ] as const;
  const scaleStyle: NodeStyles = { transition: { scale: { duration: 180, easing: "ease-out" } } };
  let selected = $state.raw(0);
  let focused = $state.raw(-1);
  let returnFocused = $state.raw(false);
  let proofRow: ElementNode | undefined;
  let returnButton: ElementNode | undefined;
  let current = $derived(proofs[selected]!);

  function selectProof(i: number, event?: { repeat?: boolean }) {
    if (!event?.repeat) selected = i;
    return true;
  }
</script>

<FocusScope y={140} width={1920} height={940} color={bg} onDismiss={onClose} initialFocus={() => proofRow}>
  <View x={96} y={48} width={1040} height={520} color={stock}>
    {#each [328, 424, 520, 616, 712] as x}
      <View {x} y={68} width={1} height={384} color={grid} />
    {/each}
    {#each [68, 164, 260, 356, 452] as y}
      <View x={328} {y} width={385} height={1} color={grid} />
    {/each}
    {#each [328, 712] as x}
      {#each [68, 452] as y}
        <View x={x - 8} {y} width={17} height={1} color={annotation} />
        <View {x} y={y - 8} width={1} height={17} color={annotation} />
      {/each}
    {/each}
    <View x={328} y={68} width={384} height={384} vector={sunCourt} color={current.print} />
    <Text x={32} y={24} width={200} height={38} fontSize={24} color={annotation} text="FIG. A" />
    <Text x={32} y={456} width={340} height={42} fontSize={24} color={annotation} text="SUN COURT / SIGNAGE" />
    <View x={826} y={468} width={12} height={12} color={current.print} />
    <Text x={852} y={456} width={168} height={42} fontSize={24} color={annotation} text={current.name + " ink"} />
  </View>

  <View x={1200} y={48} width={624} height={520} color={0x00000000}>
    <Text y={44} width={624} height={40} fontSize={25} color={lime} text="STUDY 01   /   VECTOR" />
    <Text y={103} width={624} height={114} fontSize={88} color={ink} text="Court mark" />
    <Text y={250} width={624} height={50} fontSize={36} color={muted} text="A wayfinding mark cut from" />
    <Text y={300} width={624} height={50} fontSize={36} color={muted} text="the arch and stair of Sun court." />
    <View y={391} width={624} height={2} color={line} />
    <Text y={413} width={130} height={40} fontSize={24} color={muted} text="Source" />
    <Text x={142} y={413} width={470} height={40} fontSize={26} color={ink} text="sun-court.svg?vector" />
    <Text y={462} width={130} height={40} fontSize={24} color={muted} text="Display" />
    <Text x={142} y={462} width={470} height={40} fontSize={26} color={ink} text="One vector, four sizes" />
  </View>

  <Text x={96} y={625} width={460} height={60} fontSize={40} color={ink} text="Size proofs" />
  {#if !returnFocused}
    <Text x={905} y={642} width={288} height={40} fontSize={24} color={muted} text="Left / right to compare" />
    <Text x={1190} y={642} width={320} height={40} fontSize={24} color={ink} text="OK to print with this ink" />
  {:else}
    <Text x={1190} y={642} width={320} height={40} fontSize={24} color={muted} text="Down to size proofs" />
  {/if}
  <View x={1536} y={628} width={288} height={54} color={returnFocused ? lime : surface}
    ref={(node) => returnButton = node} onFocusChanged={(has) => returnFocused = has}
    onDown={() => { proofRow?.setFocus(); return true; }}
    onEnter={(event) => { if (!event.repeat) onClose(); return true; }}
    {@attach accessibility.describe(() => ({ role: "button", label: "Back to plates", onActivate: onClose }))}>
    <View x={18} y={24} width={8} height={8} color={returnFocused ? bg : lime} />
    <Text x={42} y={9} width={232} height={40} fontSize={26} color={returnFocused ? bg : ink} text="Back to plates" />
  </View>

  <Row x={96} y={706} width={1728} height={138} style={{ gap: 24 }} scroll="none" ref={(node) => proofRow = node}
    onUp={() => { returnButton?.setFocus(); return true; }}>
    {#each proofs as { size, name, tint }, i (size)}
      {@const active = focused === i}
      <View width={560} height={138} color={surface}
        onFocusChanged={(has) => { if (has || focused === i) focused = has ? i : -1; }}
        onEnter={(event) => selectProof(i, event)}
        {@attach accessibility.describe(() => ({ role: "button", label: `${size} pixel proof, ${name} ink`,
          pressed: selected === i, onActivate: () => selectProof(i) }))}>
        <View width={560} height={4} color={active ? lime : line} />
        <View x={21} y={11} width={158} height={116} color={bg} />
        <View x={100 - size / 2} y={69 - size / 2} width={size} height={size}
          color={0x00000000} scale={active ? 1.1 : 1} style={scaleStyle}>
          <View width={size} height={size} vector={sunCourt} color={tint} />
        </View>
        <Text x={206} y={22} width={230} height={40} fontSize={24} color={active ? lime : muted}
          text={"0" + (i + 1) + "   /   " + name} />
        <Text x={204} y={61} width={230} height={60} fontSize={38} color={ink} text={size + " px"} />
        <Text x={436} y={78} width={114} height={38} fontSize={24} color={muted} text={active ? "1.10x" : "1.00x"} />
      </View>
    {/each}
  </Row>
</FocusScope>
