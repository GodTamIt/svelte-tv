<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import { flushSync, untrack } from "svelte";
  import View from "../../src/View.svelte";
  import type { ElementNode } from "../../src/core/elementNode.js";
  import { useFocusManager, type KeyEventTarget } from "../../src/core/focusManager.js";
  import { useMouse } from "../../src/navigation/useMouse.svelte.js";
  import FocusScope from "../../src/primitives/FocusScope.svelte";
  import Portal from "../../src/primitives/Portal.svelte";
  import Visible from "../../src/primitives/Visible.svelte";

  let { log, pointer = false, keys }: {
    log: (event: string) => void;
    pointer?: boolean;
    keys?: KeyEventTarget;
  } = $props();
  useFocusManager(undefined, untrack(() => keys));
  if (untrack(() => pointer)) useMouse(undefined, 0);

  let outer = $state(false);
  let inner = $state(false);
  let shown = $state(true);
  let opener = $state(true);
  let content = $state(true);
  let late = $state(false);
  let explicit = $state(false);
  let handleBack = $state(false);
  let closeOnBack = $state(false);
  let nestOnFocus = false;
  let initial: ElementNode | undefined = $state.raw();
  let fallback: ElementNode | undefined = $state.raw();

  export function open(useInitial = false) { explicit = useInitial; outer = true; }
  export function nest() { inner = true; }
  export function openNestedOnFocus() { nestOnFocus = true; outer = true; }
  export function close() { outer = false; }
  export function show(value: boolean) { shown = value; }
  export function removeOpener() { opener = false; }
  export function removeContent() { content = false; }
  export function reveal() { late = true; }
  export function claimBack(value: boolean, close = false) { handleBack = value; closeOnBack = close; }
</script>

<View id="background" width={500} height={300} onMouseClick={() => log("background click")}
  onCaptureKey={() => { log("background capture"); }}
  onCaptureKeyRelease={() => { log("background release capture"); }}
  onKeyPress={() => { log("background bubble"); }}>
  {#if opener}
    <View id="opener" width={50} height={50} autofocus onEnter={() => { outer = true; return true; }} />
  {/if}
  <View x={50} width={50} height={50} bind:ref={fallback} forwardFocus={0}>
    <View id="fallback" width={50} height={50} />
  </View>
  <Visible when={shown}>
    {#if outer}
      <FocusScope id="outer" x={100} width={100} height={100} initialFocus={explicit ? () => initial : undefined}
        fallbackFocus={() => fallback}
        onCaptureKey={() => { log("outer capture"); }}
        onCaptureKeyRelease={() => { log("outer release capture"); }}
        onKeyPress={() => { log("outer bubble"); }}
        onDismiss={() => { log("outer dismiss"); outer = false; }}>
        {#if content}
          <View width={50} height={50} bind:ref={initial} forwardFocus={0}>
            <View id="initial" width={50} height={50} />
          </View>
          <View id="outer-auto" x={50} width={50} height={50} autofocus onMouseClick={() => log("scope click")}
            onFocus={() => {
              if (!nestOnFocus) return;
              nestOnFocus = false;
              flushSync(() => { inner = true; });
            }} />
        {/if}
        {#if inner}
          <Portal mount="overlay-host">
            <FocusScope id="inner" width={100} height={100}
              onFocus={(target, _previous, scope) => { if (target === scope) log("inner root focus"); }}
              onCaptureKey={() => { log("inner capture"); }}
              onKeyPress={() => { log("inner bubble"); }}
              onDismiss={() => { log("inner dismiss"); inner = false; }}>
              <View id="inner-auto" autofocus onKeyPress={(_event, key) => {
                if (handleBack && key === "Back") {
                  log("child back");
                  if (closeOnBack) inner = false;
                  return true;
                }
              }} />
            </FocusScope>
          </Portal>
        {/if}
      </FocusScope>
    {/if}
  </Visible>
  {#if late}<View id="late" autofocus />{/if}
</View>
<View id="overlay-host" />
