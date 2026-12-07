<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import View from "../../src/View.svelte";
  import type { ElementNode } from "../../src/core/elementNode.js";
  import { useFocusManager } from "../../src/core/focusManager.js";
  import FocusScope from "../../src/primitives/FocusScope.svelte";
  import Visible from "../../src/primitives/Visible.svelte";
  import type { SceneAccessibility } from "../../src/primitives/accessibility.svelte.js";

  let { accessibility, activate, modalActivate, sceneActivate, readValue }: {
    accessibility: SceneAccessibility;
    activate: () => void;
    modalActivate: () => void;
    sceneActivate: () => void;
    readValue: () => string;
  } = $props();

  let label = $state.raw("Play");
  let pressed = $state.raw<boolean | undefined>();
  let disabled = $state.raw(false);
  let masked = $state.raw(true);
  let hidden = $state.raw(false);
  let mounted = $state.raw(true);
  let described = $state.raw(true);
  let handlesActivation = $state.raw(true);
  let modalOpen = $state.raw(false);
  let confirm: ElementNode | undefined = $state.raw();

  let button = $derived(accessibility.describe(() => ({ role: "button", label, pressed, disabled, onActivate: handlesActivation ? activate : undefined })));
  let textbox = $derived(accessibility.describe(() => ({ role: "textbox", label: "Code", get value() { return readValue(); }, masked })));
  let status = $derived(accessibility.describe(() => ({ role: "status", label: "Playback", text: pressed ? "Playing" : "Ready" })));

  useFocusManager();

  export function update(nextLabel: string, nextPressed: boolean, nextDisabled: boolean) {
    label = nextLabel;
    pressed = nextPressed;
    disabled = nextDisabled;
  }
  export function mask(next: boolean) { masked = next; }
  export function hide(next: boolean) { hidden = next; }
  export function remove() { mounted = false; }
  export function describeButton(next: boolean) { described = next; }
  export function handleActivation(next: boolean) { handlesActivation = next; }
  export function openModal() { modalOpen = true; }
</script>

{#if mounted}
  <Visible when={!hidden}>
    <View id="button" onEnter={() => { sceneActivate(); return true; }} onSpace={() => { sceneActivate(); return true; }} {@attach described ? button : undefined} />
  </Visible>
{/if}
<View id="textbox" onLeft={() => { sceneActivate(); return true; }} {@attach textbox} />
<View id="unmirrored" />
<View skipFocus {@attach status} />
{#if modalOpen}
  <FocusScope initialFocus={() => confirm}>
    <View id="confirm" bind:ref={confirm} {@attach accessibility.describe(() => ({ role: "button", label: "Confirm", onActivate: modalActivate }))} />
    <View {@attach accessibility.describe(() => ({ role: "button", label: "Unavailable", disabled: true }))} />
    <View id="details" {@attach accessibility.describe(() => ({ role: "textbox", label: "Details" }))} />
    <View id="cancel" {@attach accessibility.describe(() => ({ role: "button", label: "Cancel" }))} />
  </FocusScope>
{/if}
