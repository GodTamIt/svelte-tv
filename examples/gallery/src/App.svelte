<!-- SPDX-License-Identifier: Apache-2.0 -->

<script lang="ts">
  import { onDestroy } from "svelte";
  import { View, Text, Row, Column, type ElementNode } from "svelte-tv-native";
  import { createSceneAccessibility, FocusScope, Visible } from "svelte-tv-native/primitives";
  import { fade } from "svelte-tv-native/transition";
  import { plates, type Plate } from "./plates.js";
  import VectorStudies from "./VectorStudies.svelte";

  const bg = 0x07080bff, surface = 0x171a1eff, ink = 0xf4f5f1ff;
  const muted = 0xabb0b1ff, line = 0x303437ff, lime = 0xd4ff5aff;
  const paper = 0xf3e8cfff, clear = 0x00000000;
  let index = $state.raw(0);
  let focus = $state.raw(-1);
  let notes = $state.raw(false);
  let studies = $state.raw(false);
  let studiesFocused = $state.raw(false);
  let studiesEntry: ElementNode | undefined;
  let plateIndex: ElementNode | undefined;
  let current = $derived(plates[index]!);
  const accessibility = createSceneAccessibility();
  onDestroy(accessibility.destroy);

  function focusPlate(i: number, has: boolean) {
    if (has) {
      focus = index = i;
    } else if (focus === i) {
      focus = -1;
    }
  }

  function openNotes(event?: { repeat?: boolean }) {
    if (!event?.repeat) notes = true;
    return true;
  }

  function closeNotes() {
    notes = false;
  }

  function openStudies(event?: { repeat?: boolean }) {
    if (!event?.repeat) studies = true;
    return true;
  }

  function closeStudies() {
    studies = false;
  }
</script>

{#snippet print(plate: Plate, x: number, y: number, width: number, annotated = false)}
  <View {x} {y} {width} height={width / 2} color={plate.paper}>
    {#snippet children()}
      {#each plate.cuts as [cx, cy, w, h, color]}
        {@const left = Math.round(cx * width / 1000)}
        {@const top = Math.round(cy * width / 1000)}
        <View x={left} y={top} width={Math.round((cx + w) * width / 1000) - left}
          height={Math.round((cy + h) * width / 1000) - top} {color} />
      {/each}
      {#if annotated}
        <view transition:fade={{ duration: 200 }}>
          {#each plate.notes as note, i}
            <View x={note.at[0] * width / 1000} y={note.at[1] * width / 1000}
              width={44} height={44} color={bg}>
              <Text x={12} y={5} width={32} height={36} fontSize={28} color={paper} text={i ? "B" : "A"} />
            </View>
          {/each}
        </view>
      {/if}
    {/snippet}
  </View>
{/snippet}

{#snippet lines(words: string[], y: number, size: number, leading: number)}
  <Column {y} width={650} height={leading * words.length} style={{ gap: 0 }} scroll="none">
    {#each words as text}
      <Text width={650} height={leading} fontSize={size} color={muted} {text} />
    {/each}
  </Column>
{/snippet}

<View width={1920} height={1080} color={bg}>
  {#snippet children()}
    <View x={96} y={64} width={42} height={42} color={clear}>
      <View y={12} width={14} height={30} color={ink} />
      <View x={14} width={28} height={12} color={ink} />
      <View x={28} y={12} width={14} height={18} color={ink} />
    </View>
    <Text x={156} y={52} width={320} height={64} fontSize={44} color={ink} text="Stillform" />
    <View x={1072} y={54} width={288} height={54} color={studiesFocused ? lime : surface}
      alpha={studies ? 0 : 1} ref={(node) => studiesEntry = node}
      onFocusChanged={(has) => studiesFocused = has} onEnter={openStudies}
      onDown={() => { plateIndex?.setFocus(); return true; }}
      {@attach accessibility.describe(() => ({ role: "button", label: "Vector studies", onActivate: openStudies }))}>
      <View x={18} y={24} width={8} height={8} color={studiesFocused ? bg : lime} />
      <Text x={42} y={9} width={232} height={40} fontSize={26} color={studiesFocused ? bg : ink} text="Vector studies" />
    </View>
    <Text x={1422} y={66} width={280} height={40} fontSize={26} color={muted} text="Architecture in light" />
    <Text x={1738} y={66} width={100} height={40} fontSize={26} color={ink} text="Vol. 01" />
    <View x={96} y={138} width={1728} height={2} color={line} />

    <Visible when={!studies}>
      {@render print(current, 96, 188, 1040, notes)}
      <View x={1200} y={188} width={640} height={520} color={clear}>
        <Text y={notes ? 10 : 44} width={630} height={40} fontSize={25} color={lime}
          text={"PLATE 0" + (index + 1) + "   /   " + (notes ? "FIELD NOTES" : current.time)} />
        <Text y={notes ? 60 : 103} width={645} height={114} fontSize={notes ? 70 : 88} color={ink} text={current.title} />
        {#if notes}
          {#each current.notes as note, i}
            {@const top = 179 + 155 * i}
            <Text y={top + 4} width={44} height={40} fontSize={26} color={paper} text={i ? "B" : "A"} />
            <Text x={48} y={top} width={585} height={48} fontSize={34} color={ink} text={note.heading} />
            {@render lines(note.lines, top + 50, 28, 38)}
          {/each}
        {:else}
          {@render lines(current.caption, 250, 36, 50)}
          <Text y={435} width={120} height={44} fontSize={26} color={muted} text="Palette" />
          {#each current.inks as color, i}
            <View x={115 + i * 44} y={440} width={38} height={26} {color} />
          {/each}
        {/if}
      </View>

      <Text x={96} y={765} width={480} height={60} fontSize={40} color={ink} text="Plate index" />
      {#if !notes && !studiesFocused}
        <Text x={988} y={782} width={270} height={40} fontSize={24} color={lime} text="Up for vector studies" />
      {/if}
      {#if !notes}
        <Text x={1272} y={782} width={270} height={40} fontSize={24} color={muted}
          text={studiesFocused ? "Down to plate index" : "Left / right to browse"} />
      {/if}
      <Text x={1554} y={782} width={286} height={40} fontSize={24} color={ink}
        text={notes ? "Back or OK to close" : studiesFocused ? "OK for vector studies" : "OK for field notes"} />

      <Row x={96} y={846} width={1728} height={138} style={{ gap: 24 }} scroll="none" autofocus ref={(node) => plateIndex = node}
        onUp={() => { studiesEntry?.setFocus(); return true; }}>
        {#each plates as plate, i (plate.title)}
          {@const active = (notes ? index : focus) === i}
          <View width={560} height={138} color={active ? ink : surface}
            onFocusChanged={(has) => focusPlate(i, has)} onEnter={openNotes}
            {@attach accessibility.describe(() => ({ role: "button", label: `Field notes: ${plate.title}`,
              onActivate: () => { index = i; openNotes(); } }))}>
            {@render print(plate, 20, 29, 160)}
            <Text x={206} y={22} width={330} height={40} fontSize={24} color={active ? 0x444a47ff : muted}
              text={"0" + (i + 1) + "   /   " + plate.light} />
            <Text x={204} y={61} width={340} height={60} fontSize={38} color={active ? bg : ink} text={plate.title} />
          </View>
        {/each}
      </Row>
    </Visible>

    {#if studies}
      <VectorStudies {accessibility} onClose={closeStudies} />
    {/if}

    {#if notes}
      <FocusScope onDismiss={closeNotes} onEnter={(event) => {
        if (!event.repeat) closeNotes();
        return true;
      }} {@attach accessibility.describe(() => ({ role: "button", label: "Close field notes", onActivate: closeNotes }))} />
    {/if}
  {/snippet}
</View>
