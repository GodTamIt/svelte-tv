<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import { untrack } from "svelte";
  import View from "../../src/View.svelte";
  import { useFocusManager, type KeyEventTarget } from "../../src/core/focusManager.js";
  import FocusScope from "../../src/primitives/FocusScope.svelte";
  import RemoteTextEntry from "../../src/primitives/RemoteTextEntry.svelte";
  import type { SceneAccessibility } from "../../src/primitives/accessibility.svelte.js";

  interface Props {
    keys: KeyEventTarget;
    accessibility: SceneAccessibility;
    value: string;
    mode?: "text" | "numeric";
    masked?: boolean;
    maxLength?: number;
    onSubmit: (value: string) => void;
    onCancel: () => void;
    onBack: () => void;
  }

  let { keys, accessibility, value, mode: initialMode, masked, maxLength, onSubmit, onCancel, onBack }: Props = $props();
  let open = $state(false);
  let mode = $state(untrack(() => initialMode));
  let covered = $state(false);
  useFocusManager(undefined, untrack(() => keys));

  export function setMode(next: Props["mode"]) { mode = next; }
  export function cover() { covered = true; }
</script>

<View id="remote-entry-opener" autofocus onEnter={(event) => {
  if (!event.repeat) open = true;
  return true;
}} onBack={() => { onBack(); return true; }} />

{#if open}
  <RemoteTextEntry label="Entry" {accessibility} {value} {mode} {masked} {maxLength}
    onSubmit={(next) => { open = false; onSubmit(next); }}
    onCancel={() => { open = false; onCancel(); }} />
{/if}

{#if covered}
  <FocusScope onDismiss={() => { covered = false; }}>
    <View autofocus id="remote-entry-cover" />
  </FocusScope>
{/if}
